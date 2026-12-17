import 'package:stint_core/stint_core.dart';

/// Where services send realtime events (the WebSocket hub in production).
abstract interface class EventPublisher {
  /// Delivers [event] to every open socket of [userId].
  void publish(String userId, RealtimeEvent event);
}

/// Drops all events (used where realtime is irrelevant).
class NoopEventPublisher implements EventPublisher {
  const NoopEventPublisher();

  @override
  void publish(String userId, RealtimeEvent event) {}
}
