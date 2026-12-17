import 'package:drift/drift.dart';
import 'package:stint_core/stint_core.dart' as core;

import '../db/database.dart';

/// Persisted state of a running timer (the contract's `TimerState` minus `serverTime`).
class RunningTimer {
  const RunningTimer({
    required this.projectId,
    required this.note,
    required this.startedAt,
    required this.utcOffsetMinutes,
  });

  final String projectId;
  final String note;
  final DateTime startedAt;
  final int utcOffsetMinutes;

  RunningTimer copyWith({String? projectId, String? note}) => RunningTimer(
    projectId: projectId ?? this.projectId,
    note: note ?? this.note,
    startedAt: startedAt,
    utcOffsetMinutes: utcOffsetMinutes,
  );

  core.TimerState toState(DateTime serverTime) => core.TimerState(
    running: true,
    projectId: projectId,
    note: note,
    startedAt: startedAt,
    utcOffsetMinutes: utcOffsetMinutes,
    serverTime: serverTime,
  );
}

class TimerRepository {
  const TimerRepository(this._db);

  final StintDatabase _db;

  Future<RunningTimer?> get(String userId) async {
    final row = await (_db.select(
      _db.runningTimers,
    )..where((t) => t.userId.equals(userId))).getSingleOrNull();
    if (row == null) return null;
    return RunningTimer(
      projectId: row.projectId,
      note: row.note,
      startedAt: row.startedAt.toUtc(),
      utcOffsetMinutes: row.utcOffsetMinutes,
    );
  }

  Future<void> insert(String userId, RunningTimer timer) async {
    await _db
        .into(_db.runningTimers)
        .insert(
          RunningTimersCompanion.insert(
            userId: userId,
            projectId: timer.projectId,
            note: Value(timer.note),
            startedAt: timer.startedAt,
            utcOffsetMinutes: timer.utcOffsetMinutes,
          ),
        );
  }

  Future<void> update(String userId, {String? projectId, String? note}) async {
    await (_db.update(
      _db.runningTimers,
    )..where((t) => t.userId.equals(userId))).write(
      RunningTimersCompanion(
        projectId: Value.absentIfNull(projectId),
        note: Value.absentIfNull(note),
      ),
    );
  }

  Future<bool> delete(String userId) async {
    final count = await (_db.delete(
      _db.runningTimers,
    )..where((t) => t.userId.equals(userId))).go();
    return count > 0;
  }

  Future<bool> usesProject(String userId, String projectId) async {
    final row =
        await (_db.select(_db.runningTimers)..where(
              (t) => t.userId.equals(userId) & t.projectId.equals(projectId),
            ))
            .getSingleOrNull();
    return row != null;
  }
}
