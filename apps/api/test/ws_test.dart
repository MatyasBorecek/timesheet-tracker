import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:shelf/shelf_io.dart' as shelf_io;
import 'package:test/test.dart';
import 'package:web_socket_channel/io.dart';

import 'support/test_app.dart';

/// A connected test socket with a queue of received JSON frames.
class Socket {
  Socket._(this.channel) {
    channel.stream.listen(
      (frame) =>
          _frames.add(jsonDecode(frame as String) as Map<String, Object?>),
      onDone: _done.complete,
      onError: (Object _) {},
    );
  }

  static Future<Socket> open(int port) async {
    final channel = IOWebSocketChannel.connect(
      'ws://localhost:$port/api/v1/ws',
    );
    await channel.ready;
    return Socket._(channel);
  }

  final IOWebSocketChannel channel;
  final _frames = StreamController<Map<String, Object?>>();
  final _done = Completer<void>();
  late final _queue = StreamIterator(_frames.stream);

  void send(Object frame) =>
      channel.sink.add(frame is String ? frame : jsonEncode(frame));

  void auth(String token) => send({'type': 'auth', 'token': token});

  Future<Map<String, Object?>> next() async {
    if (!await _queue.moveNext().timeout(const Duration(seconds: 5))) {
      throw StateError('socket closed');
    }
    return _queue.current;
  }

  /// Waits for the next frame of [type], skipping others.
  Future<Map<String, Object?>> nextOf(String type) async {
    for (var i = 0; i < 20; i++) {
      final frame = await next();
      if (frame['type'] == type) return frame;
    }
    throw StateError('no $type frame');
  }

  Future<void> get closed => _done.future.timeout(const Duration(seconds: 5));

  int? get closeCode => channel.closeCode;

  Future<void> close() async {
    await channel.sink.close();
  }
}

/// A syntactically valid JWT with an arbitrary header and a bogus signature.
String forgedToken(Map<String, Object?> header) {
  String part(Object? json) =>
      base64Url.encode(utf8.encode(jsonEncode(json))).replaceAll('=', '');
  return '${part(header)}.${part({'sub': 'x', 'exp': 4102444800})}.c2ln';
}

void main() {
  late TestApp t;
  late HttpServer server;
  late Session s;
  late String projectId;

  Future<void> boot({
    Duration auth = const Duration(seconds: 5),
    Duration idle = const Duration(seconds: 60),
    Duration tokenTtl = const Duration(days: 2),
  }) async {
    t = TestApp(
      config: testConfig(
        wsAuthTimeout: auth,
        wsIdleTimeout: idle,
      ).copyWith(accessTokenTtl: tokenTtl),
    );
    server = await shelf_io.serve(t.app.handler, 'localhost', 0);
    s = await t.client.register();
    projectId = (await s.project('Alpha'))['id']! as String;
  }

  Future<Socket> connected([Session? who]) async {
    final socket = await Socket.open(server.port);
    socket.auth((who ?? s).token);
    expect((await socket.next())['type'], 'auth.ok');
    expect((await socket.next())['type'], 'timer.updated');
    return socket;
  }

  tearDown(() async {
    await t.close();
    await server.close(force: true);
  });

  group('handshake', () {
    test('auth.ok followed by the timer snapshot', () async {
      await boot();
      final socket = await Socket.open(server.port);
      socket.auth(s.token);
      final ok = await socket.next();
      expect(ok['type'], 'auth.ok');
      expect(ok['sentAt'], isA<String>());
      final snapshot = await socket.next();
      expect(snapshot['type'], 'timer.updated');
      expect((snapshot['timer']! as Map)['running'], false);
      await socket.close();
    });

    test('the snapshot shows a timer that is already running', () async {
      await boot();
      await s.post(
        '/timer/start',
        body: {'projectId': projectId, 'utcOffsetMinutes': 0},
      );
      final socket = await Socket.open(server.port);
      socket.auth(s.token);
      await socket.next();
      final snapshot = await socket.next();
      expect((snapshot['timer']! as Map)['running'], true);
      await socket.close();
    });

    test('an invalid token closes with 4401', () async {
      await boot();
      final socket = await Socket.open(server.port);
      socket.auth('not-a-jwt');
      await socket.closed;
      expect(socket.closeCode, 4401);
    });

    test('an expired token closes with 4401', () async {
      await boot(tokenTtl: const Duration(minutes: 15));
      t.clock.advance(const Duration(hours: 1));
      final socket = await Socket.open(server.port);
      socket.auth(s.token);
      await socket.closed;
      expect(socket.closeCode, 4401);
    });

    test('a first frame other than auth closes with 4401', () async {
      await boot();
      final socket = await Socket.open(server.port);
      socket.send({'type': 'ping'});
      await socket.closed;
      expect(socket.closeCode, 4401);
    });

    test('no auth frame within the timeout closes with 4401', () async {
      await boot(auth: const Duration(milliseconds: 200));
      final socket = await Socket.open(server.port);
      await socket.closed;
      expect(socket.closeCode, 4401);
    });

    test('a malformed frame closes with 4400', () async {
      await boot();
      final socket = await Socket.open(server.port);
      socket.send('this is not json');
      await socket.closed;
      expect(socket.closeCode, 4400);
    });

    test('a token with a forged algorithm closes with 4401', () async {
      await boot();
      for (final header in [
        {'alg': 'none', 'typ': 'JWT'},
        {'alg': 'RS256', 'typ': 'JWT'},
        {'typ': 'JWT'},
        {'alg': 7},
      ]) {
        final socket = await Socket.open(server.port);
        socket.auth(forgedToken(header));
        await socket.closed;
        expect(socket.closeCode, 4401, reason: '$header');
      }
    });

    test('an oversized frame closes with 4400', () async {
      await boot();
      final socket = await Socket.open(server.port);
      socket.send('{"type":"auth","token":"${'x' * 20000}"}');
      await socket.closed;
      expect(socket.closeCode, 4400);
    });

    test('the socket closes with 4401 when its access token expires', () async {
      await boot(tokenTtl: const Duration(seconds: 1));
      final socket = await connected();
      await socket.closed;
      expect(socket.closeCode, 4401);
    });

    test('an unknown message type after auth closes with 4400', () async {
      await boot();
      final socket = await connected();
      socket.send({'type': 'dance'});
      await socket.closed;
      expect(socket.closeCode, 4400);
    });
  });

  group('keep-alive', () {
    test('ping is answered with pong', () async {
      await boot();
      final socket = await connected();
      socket.send({'type': 'ping'});
      expect((await socket.next())['type'], 'pong');
      await socket.close();
    });

    test('a silent socket is closed with 4408', () async {
      await boot(idle: const Duration(milliseconds: 300));
      final socket = await connected();
      await socket.closed;
      expect(socket.closeCode, 4408);
    });

    test('pings keep the socket alive', () async {
      await boot(idle: const Duration(milliseconds: 400));
      final socket = await connected();
      for (var i = 0; i < 4; i++) {
        await Future<void>.delayed(const Duration(milliseconds: 200));
        socket.send({'type': 'ping'});
        expect((await socket.next())['type'], 'pong');
      }
      await socket.close();
    });

    test('shutdown closes sockets with 1000', () async {
      await boot();
      final socket = await connected();
      await t.app.hub.close();
      await socket.closed;
      expect(socket.closeCode, 1000);
      expect(socket.channel.closeReason, 'server shutting down');
    });
  });

  group('fan-out', () {
    test('REST changes reach every socket of the user', () async {
      await boot();
      final a = await connected();
      final b = await connected();

      final created = await s.entry(projectId, '2026-03-04', 540, 60);
      for (final socket in [a, b]) {
        final event = await socket.next();
        expect(event['type'], 'entry.created');
        expect((event['entry']! as Map)['id'], created['id']);
      }

      await s.patch('/entries/${created['id']}', body: {'note': 'edited'});
      for (final socket in [a, b]) {
        final event = await socket.next();
        expect(event['type'], 'entry.updated');
        expect((event['entry']! as Map)['note'], 'edited');
      }

      await s.delete('/entries/${created['id']}');
      for (final socket in [a, b]) {
        final event = await socket.next();
        expect(event['type'], 'entry.deleted');
        expect(event['id'], created['id']);
      }
      await a.close();
      await b.close();
    });

    test('project events', () async {
      await boot();
      final socket = await connected();

      final project = await s.project('Beta');
      var event = await socket.next();
      expect(event['type'], 'project.upserted');
      expect((event['project']! as Map)['id'], project['id']);

      await s.patch('/projects/${project['id']}', body: {'archived': true});
      event = await socket.next();
      expect(event['type'], 'project.upserted');
      expect((event['project']! as Map)['archived'], true);

      await s.delete('/projects/${project['id']}');
      event = await socket.next();
      expect(event['type'], 'project.deleted');
      expect(event['id'], project['id']);
      await socket.close();
    });

    test('timer lifecycle: start, update, stop books entries', () async {
      await boot();
      final socket = await connected();

      await s.post(
        '/timer/start',
        body: {'projectId': projectId, 'utcOffsetMinutes': 0},
      );
      var event = await socket.next();
      expect(event['type'], 'timer.updated');
      expect((event['timer']! as Map)['running'], true);

      await s.patch('/timer', body: {'note': 'focus'});
      event = await socket.next();
      expect((event['timer']! as Map)['note'], 'focus');

      t.clock.advance(const Duration(minutes: 30));
      await s.post('/timer/stop');
      event = await socket.next();
      expect(event['type'], 'timer.updated');
      expect((event['timer']! as Map)['running'], false);
      event = await socket.next();
      expect(event['type'], 'entry.created');
      expect((event['entry']! as Map)['source'], 'timer');

      await s.post(
        '/timer/start',
        body: {'projectId': projectId, 'utcOffsetMinutes': 0},
      );
      await socket.nextOf('timer.updated');
      await s.delete('/timer');
      event = await socket.next();
      expect(event['type'], 'timer.updated');
      expect((event['timer']! as Map)['running'], false);
      await socket.close();
    });

    test('events are not delivered to other users', () async {
      await boot();
      final bob = await t.client.register(email: 'bob@example.com');
      final mine = await connected();
      final his = await connected(bob);

      await s.entry(projectId, '2026-03-04', 540, 60);
      expect((await mine.next())['type'], 'entry.created');

      // Bob's socket stays quiet: his next frame is the pong to his own ping.
      his.send({'type': 'ping'});
      expect((await his.next())['type'], 'pong');
      await mine.close();
      await his.close();
    });

    test('a closed socket is dropped and others keep receiving', () async {
      await boot();
      final a = await connected();
      final b = await connected();
      await a.close();
      await a.closed;

      await s.entry(projectId, '2026-03-04', 540, 15);
      expect((await b.next())['type'], 'entry.created');
      await b.close();
    });
  });
}
