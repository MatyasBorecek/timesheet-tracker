import 'package:stint_core/stint_core.dart';

import '../clock.dart';
import '../db/database.dart';
import '../realtime/event_publisher.dart';

/// Collects realtime events during a transaction; they are published only
/// after the transaction has committed.
class PendingEvents {
  final List<RealtimeEvent Function(DateTime sentAt)> _factories = [];

  void add(RealtimeEvent Function(DateTime sentAt) factory) =>
      _factories.add(factory);
}

/// Runs a unit of work in one DB transaction, then fans its events out.
class UnitOfWork {
  UnitOfWork(this._db, this._publisher, this._clock);

  final StintDatabase _db;
  final EventPublisher _publisher;
  final Clock _clock;

  Future<T> run<T>(
    String userId,
    Future<T> Function(PendingEvents events) body,
  ) async {
    final events = PendingEvents();
    final result = await _db.transaction(() => body(events));
    for (final factory in events._factories) {
      _publisher.publish(userId, factory(_clock()));
    }
    return result;
  }
}
