import 'package:drift/drift.dart';
import 'package:stint_core/stint_core.dart' as core;

import '../db/database.dart';

class ProjectRepository {
  const ProjectRepository(this._db);

  final StintDatabase _db;

  /// Case-folded form used for per-user name uniqueness.
  static String nameKey(String name) => name.toLowerCase();

  Future<List<core.Project>> list(
    String userId, {
    required bool includeArchived,
  }) async {
    final query = _db.select(_db.projects)
      ..where((t) => t.userId.equals(userId));
    if (!includeArchived) query.where((t) => t.archived.equals(false));
    query.orderBy([
      (t) => OrderingTerm.asc(t.nameKey),
      (t) => OrderingTerm.asc(t.id),
    ]);
    return (await query.get()).map(_map).toList();
  }

  Future<core.Project?> byId(String userId, String id) async {
    final row =
        await (_db.select(_db.projects)
              ..where((t) => t.userId.equals(userId) & t.id.equals(id)))
            .getSingleOrNull();
    return row == null ? null : _map(row);
  }

  Future<List<core.Project>> byIds(String userId, Iterable<String> ids) async {
    final wanted = ids.toSet();
    if (wanted.isEmpty) return const [];
    final rows = await (_db.select(
      _db.projects,
    )..where((t) => t.userId.equals(userId) & t.id.isIn(wanted))).get();
    return rows.map(_map).toList();
  }

  Future<bool> nameTaken(String userId, String name, {String? exceptId}) async {
    final query = _db.select(_db.projects)
      ..where((t) => t.userId.equals(userId) & t.nameKey.equals(nameKey(name)));
    if (exceptId != null) query.where((t) => t.id.equals(exceptId).not());
    return (await query.get()).isNotEmpty;
  }

  Future<void> insert(String userId, core.Project p) async {
    await _db
        .into(_db.projects)
        .insert(
          ProjectsCompanion.insert(
            id: p.id,
            userId: userId,
            name: p.name,
            nameKey: nameKey(p.name),
            color: p.color,
            clientName: Value(p.clientName),
            archived: Value(p.archived),
            createdAt: p.createdAt,
          ),
        );
  }

  Future<void> update(String userId, core.Project p) async {
    await (_db.update(
      _db.projects,
    )..where((t) => t.userId.equals(userId) & t.id.equals(p.id))).write(
      ProjectsCompanion(
        name: Value(p.name),
        nameKey: Value(nameKey(p.name)),
        color: Value(p.color),
        clientName: Value(p.clientName),
        archived: Value(p.archived),
      ),
    );
  }

  Future<void> delete(String userId, String id) async {
    await (_db.delete(
      _db.projects,
    )..where((t) => t.userId.equals(userId) & t.id.equals(id))).go();
  }

  Future<bool> hasEntries(String userId, String id) async {
    final count = _db.timeEntries.id.count();
    final row =
        await (_db.selectOnly(_db.timeEntries)
              ..addColumns([count])
              ..where(
                _db.timeEntries.userId.equals(userId) &
                    _db.timeEntries.projectId.equals(id),
              ))
            .getSingle();
    return (row.read(count) ?? 0) > 0;
  }

  static core.Project _map(ProjectRow row) => core.Project(
    id: row.id,
    name: row.name,
    color: row.color,
    clientName: row.clientName,
    archived: row.archived,
    createdAt: row.createdAt.toUtc(),
  );
}
