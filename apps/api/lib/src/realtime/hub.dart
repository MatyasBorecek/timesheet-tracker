import 'dart:async';
import 'dart:convert';

import 'package:logging/logging.dart';
import 'package:shelf/shelf.dart';
import 'package:shelf_web_socket/shelf_web_socket.dart';
import 'package:stint_core/stint_core.dart';
import 'package:web_socket_channel/web_socket_channel.dart';

import '../clock.dart';
import '../services/timer_service.dart';
import '../services/token_service.dart';
import 'event_publisher.dart';

final _log = Logger('realtime');

/// Close codes from docs/realtime.md.
const closeMalformed = 4400;
const closeUnauthenticated = 4401;
const closeIdle = 4408;

/// Normal closure, used for server shutdown. `package:web_socket` refuses to
/// send 1001 ("going away"), so the reason text carries the meaning.
const closeNormal = 1000;

/// Largest accepted client frame; the protocol only has tiny JSON messages.
const _maxFrameChars = 16 * 1024;

/// WebSocket hub: authenticates sockets, answers pings and fans events out to
/// every socket of the owning user.
class RealtimeHub implements EventPublisher {
  RealtimeHub({
    required TokenService tokens,
    required TimerService timers,
    required Clock clock,
    required this.authTimeout,
    required this.idleTimeout,
  }) : _tokens = tokens,
       _timers = timers,
       _clock = clock;

  final TokenService _tokens;
  final TimerService _timers;
  final Clock _clock;
  final Duration authTimeout;
  final Duration idleTimeout;

  final Map<String, Set<_Connection>> _byUser = {};
  final Set<_Connection> _all = {};
  bool _closed = false;

  /// Shelf handler for `GET /api/v1/ws`.
  ///
  /// No Origin allow-list: the socket authenticates with a first-frame token,
  /// never with ambient cookies, so cross-site hijacking gains nothing.
  late final Handler handler = webSocketHandler(_onConnect);

  int get connectionCount => _all.length;

  @override
  void publish(String userId, RealtimeEvent event) {
    final connections = _byUser[userId];
    if (connections == null) return;
    final frame = jsonEncode(event.toJson());
    for (final connection in connections.toList()) {
      connection.deliver(frame);
    }
  }

  /// Closes every socket with 1000 and reason "server shutting down".
  Future<void> close() async {
    _closed = true;
    await Future.wait([
      for (final c in _all.toList())
        c.close(closeNormal, 'server shutting down'),
    ]);
  }

  void _onConnect(WebSocketChannel channel, String? protocol) {
    final connection = _Connection(this, channel);
    if (_closed) {
      unawaited(connection.close(closeNormal, 'server shutting down'));
      return;
    }
    _all.add(connection);
    connection.start();
  }

  void _register(String userId, _Connection connection) =>
      _byUser.putIfAbsent(userId, () => {}).add(connection);

  void _remove(_Connection connection) {
    _all.remove(connection);
    final userId = connection.userId;
    if (userId == null) return;
    final set = _byUser[userId];
    if (set == null) return;
    set.remove(connection);
    if (set.isEmpty) _byUser.remove(userId);
  }
}

class _Connection {
  _Connection(this._hub, this._channel);

  final RealtimeHub _hub;
  final WebSocketChannel _channel;
  StreamSubscription<Object?>? _subscription;
  Timer? _timer;
  Timer? _expiryTimer;
  String? userId;
  bool _closed = false;

  /// False until `auth.ok` and the timer snapshot were sent; events that
  /// arrive in between are buffered so the client sees them in order.
  bool _ready = false;
  final List<String> _buffer = [];

  void start() {
    _timer = Timer(
      _hub.authTimeout,
      () => close(closeUnauthenticated, 'authentication timeout'),
    );
    _subscription = _channel.stream.listen(
      _onFrame,
      onDone: _dispose,
      onError: (Object _) => _dispose(),
      cancelOnError: true,
    );
  }

  void _onFrame(Object? frame) {
    if (_closed) return;
    final message = _parse(frame);
    if (message == null) {
      unawaited(close(closeMalformed, 'malformed frame'));
      return;
    }
    final type = message['type'];
    if (userId == null) {
      if (type != 'auth') {
        unawaited(close(closeUnauthenticated, 'authenticate first'));
        return;
      }
      unawaited(_authenticate(message['token']));
      return;
    }
    _restartIdleTimer();
    switch (type) {
      case 'ping':
        _send(jsonEncode(RealtimeEvent.pong(_hub._clock()).toJson()));
      case 'auth':
        break; // Already authenticated; ignore a repeated auth frame.
      default:
        unawaited(close(closeMalformed, 'unknown message type'));
    }
  }

  JsonMap? _parse(Object? frame) {
    if (frame is! String || frame.length > _maxFrameChars) return null;
    try {
      final decoded = jsonDecode(frame);
      if (decoded is Map<String, Object?> && decoded['type'] is String) {
        return decoded;
      }
    } on FormatException {
      return null;
    }
    return null;
  }

  Future<void> _authenticate(Object? token) async {
    if (token is! String || token.isEmpty) {
      await close(closeUnauthenticated, 'missing token');
      return;
    }
    final String id;
    final DateTime expiresAt;
    try {
      final claims = _hub._tokens.verifyClaims(token);
      id = claims.userId;
      expiresAt = claims.expiresAt;
    } on Object {
      await close(closeUnauthenticated, 'invalid or expired token');
      return;
    }
    if (_closed || userId != null) return;
    userId = id;
    // A socket never outlives the access token it authenticated with.
    _expiryTimer = Timer(
      expiresAt.difference(_hub._clock()),
      () => close(closeUnauthenticated, 'token expired'),
    );
    _hub._register(id, this);
    _restartIdleTimer();
    try {
      _send(jsonEncode(RealtimeEvent.authOk(_hub._clock()).toJson()));
      final snapshot = await _hub._timers.get(id);
      _send(
        jsonEncode(
          RealtimeEvent.timerUpdated(_hub._clock(), snapshot).toJson(),
        ),
      );
    } catch (e, stack) {
      _log.warning('Could not send the initial snapshot', e, stack);
    }
    _ready = true;
    for (final frame in _buffer) {
      _send(frame);
    }
    _buffer.clear();
  }

  void deliver(String frame) {
    if (_closed) return;
    if (_ready) {
      _send(frame);
    } else {
      _buffer.add(frame);
    }
  }

  void _send(String frame) {
    if (_closed) return;
    try {
      _channel.sink.add(frame);
    } catch (e) {
      _log.fine('Send failed, dropping socket: $e');
      unawaited(close(closeNormal, 'send failed'));
    }
  }

  void _restartIdleTimer() {
    _timer?.cancel();
    _timer = Timer(_hub.idleTimeout, () => close(closeIdle, 'idle timeout'));
  }

  Future<void> close(int code, String reason) async {
    if (_closed) return;
    _markClosed();
    try {
      // The subscription stays open so the close handshake can complete.
      await _channel.sink.close(code, reason);
    } catch (_) {
      // The peer is already gone.
    }
  }

  void _markClosed() {
    if (_closed) return;
    _closed = true;
    _timer?.cancel();
    _expiryTimer?.cancel();
    _hub._remove(this);
  }

  /// The peer went away (stream done or failed).
  void _dispose() {
    _markClosed();
    unawaited(_subscription?.cancel());
  }
}
