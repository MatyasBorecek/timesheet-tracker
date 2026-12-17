import 'package:drift/drift.dart';
import 'package:stint_core/stint_core.dart' as core;

import '../db/database.dart';

class EntryRepository {
  const EntryRepository(this._db);

  final StintDatabase _db;

  /// Entries in `[from, to]` ordered by date, start minute, id.
  Future<List<core.TimeEntry>> list(
    String userId, {
    required core.LocalDate from,
    required core.LocalDate to,
    String? projectId,
  }) async {
    final query = _db.select(_db.timeEntries)
      ..where(
        (t) =>
            t.userId.equals(userId) &
            t.date.isBiggerOrEqualValue(from.toString()) &
            t.date.isSmallerOrEqualValue(to.toString()),
      );
    if (projectId != null) query.where((t) => t.projectId.equals(projectId));
    query.orderBy([
      (t) => OrderingTerm.asc(t.date),
      (t) => OrderingTerm.asc(t.startMinute),
      (t) => OrderingTerm.asc(t.id),
    ]);
    return (await query.get()).map(_map).toList();
  }

  Future<core.TimeEntry?> byId(String userId, String id) async {
    final row =
        await (_db.select(_db.timeEntries)
              ..where((t) => t.userId.equals(userId) & t.id.equals(id)))
            .getSingleOrNull();
    return row == null ? null : _map(row);
  }

  /// Occupied minute ranges per date for `[from, to]`, optionally ignoring one entry.
  Future<Map<core.LocalDate, List<core.MinuteRange>>> occupied(
    String userId, {
    required core.LocalDate from,
    required core.LocalDate to,
    String? exceptId,
  }) async {
    final entries = await list(userId, from: from, to: to);
    final result = <core.LocalDate, List<core.MinuteRange>>{};
    for (final e in entries) {
      if (e.id == exceptId) continue;
      (result[e.date] ??= []).add(
        core.MinuteRange.ofDuration(e.startMinute, e.durationMinutes),
      );
    }
    return result;
  }

  Future<void> insert(String userId, core.TimeEntry e) async {
    await _db
        .into(_db.timeEntries)
        .insert(
          TimeEntriesCompanion.insert(
            id: e.id,
            userId: userId,
            projectId: e.projectId,
            date: e.date.toString(),
            startMinute: e.startMinute,
            durationMinutes: e.durationMinutes,
            note: Value(e.note),
            source: e.source.name,
            createdAt: e.createdAt,
            updatedAt: e.updatedAt,
          ),
        );
  }

  Future<void> update(String userId, core.TimeEntry e) async {
    await (_db.update(
      _db.timeEntries,
    )..where((t) => t.userId.equals(userId) & t.id.equals(e.id))).write(
      TimeEntriesCompanion(
        projectId: Value(e.projectId),
        date: Value(e.date.toString()),
        startMinute: Value(e.startMinute),
        durationMinutes: Value(e.durationMinutes),
        note: Value(e.note),
        updatedAt: Value(e.updatedAt),
      ),
    );
  }

  Future<bool> delete(String userId, String id) async {
    final count = await (_db.delete(
      _db.timeEntries,
    )..where((t) => t.userId.equals(userId) & t.id.equals(id))).go();
    return count > 0;
  }

  static core.TimeEntry _map(TimeEntryRow row) => core.TimeEntry(
    id: row.id,
    projectId: row.projectId,
    date: core.LocalDate.parse(row.date),
    startMinute: row.startMinute,
    durationMinutes: row.durationMinutes,
    note: row.note,
    source: core.EntrySource.parse(row.source),
    createdAt: row.createdAt.toUtc(),
    updatedAt: row.updatedAt.toUtc(),
  );
}
