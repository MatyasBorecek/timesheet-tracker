import 'package:drift/drift.dart';
import 'package:stint_core/stint_core.dart' as core;

import '../db/database.dart';

/// A user together with the stored password hash (never serialised).
class UserRecord {
  const UserRecord(this.user, this.passwordHash);

  final core.User user;
  final String passwordHash;
}

class UserRepository {
  const UserRepository(this._db);

  final StintDatabase _db;

  Future<void> insert(UserRecord record) async {
    final u = record.user;
    await _db
        .into(_db.users)
        .insert(
          UsersCompanion.insert(
            id: u.id,
            email: u.email,
            displayName: u.displayName,
            passwordHash: record.passwordHash,
            weeklyTargetMinutes: Value(u.weeklyTargetMinutes),
            createdAt: u.createdAt,
          ),
        );
  }

  Future<UserRecord?> byId(String id) async {
    final row = await (_db.select(
      _db.users,
    )..where((t) => t.id.equals(id))).getSingleOrNull();
    return row == null ? null : _map(row);
  }

  Future<UserRecord?> byEmail(String email) async {
    final row = await (_db.select(
      _db.users,
    )..where((t) => t.email.equals(email))).getSingleOrNull();
    return row == null ? null : _map(row);
  }

  Future<bool> emailExists(String email) async =>
      (await byEmail(email)) != null;

  /// Applies the given changes and returns the updated user.
  Future<core.User?> update(
    String id, {
    String? displayName,
    int? weeklyTargetMinutes,
  }) async {
    await (_db.update(_db.users)..where((t) => t.id.equals(id))).write(
      UsersCompanion(
        displayName: Value.absentIfNull(displayName),
        weeklyTargetMinutes: Value.absentIfNull(weeklyTargetMinutes),
      ),
    );
    return (await byId(id))?.user;
  }

  static UserRecord _map(UserRow row) => UserRecord(
    core.User(
      id: row.id,
      email: row.email,
      displayName: row.displayName,
      weeklyTargetMinutes: row.weeklyTargetMinutes,
      createdAt: row.createdAt.toUtc(),
    ),
    row.passwordHash,
  );
}
