import 'package:drift/drift.dart';

import '../db/database.dart';

class RefreshTokenRecord {
  const RefreshTokenRecord({
    required this.id,
    required this.userId,
    required this.familyId,
    required this.createdAt,
    required this.expiresAt,
    this.revokedAt,
    this.replacedById,
  });

  final String id;
  final String userId;
  final String familyId;
  final DateTime createdAt;
  final DateTime expiresAt;
  final DateTime? revokedAt;
  final String? replacedById;

  bool get isRevoked => revokedAt != null;
}

class RefreshTokenRepository {
  const RefreshTokenRepository(this._db);

  final StintDatabase _db;

  Future<void> insert({
    required String id,
    required String userId,
    required String familyId,
    required String tokenHash,
    required DateTime createdAt,
    required DateTime expiresAt,
  }) async {
    await _db
        .into(_db.refreshTokens)
        .insert(
          RefreshTokensCompanion.insert(
            id: id,
            userId: userId,
            familyId: familyId,
            tokenHash: tokenHash,
            createdAt: createdAt,
            expiresAt: expiresAt,
          ),
        );
  }

  Future<RefreshTokenRecord?> byHash(String tokenHash) async {
    final row = await (_db.select(
      _db.refreshTokens,
    )..where((t) => t.tokenHash.equals(tokenHash))).getSingleOrNull();
    return row == null ? null : _map(row);
  }

  Future<RefreshTokenRecord?> byId(String id) async {
    final row = await (_db.select(
      _db.refreshTokens,
    )..where((t) => t.id.equals(id))).getSingleOrNull();
    return row == null ? null : _map(row);
  }

  /// Marks a token as rotated: revoked and pointing at its replacement.
  Future<void> markRotated(
    String id, {
    required String replacedById,
    required DateTime at,
  }) async {
    await (_db.update(_db.refreshTokens)..where((t) => t.id.equals(id))).write(
      RefreshTokensCompanion(
        revokedAt: Value(at),
        replacedById: Value(replacedById),
      ),
    );
  }

  /// Revokes every still-active token of a family.
  Future<void> revokeFamily(String familyId, DateTime at) async {
    await (_db.update(_db.refreshTokens)
          ..where((t) => t.familyId.equals(familyId) & t.revokedAt.isNull()))
        .write(RefreshTokensCompanion(revokedAt: Value(at)));
  }

  /// Removes expired rows; returns how many were deleted.
  Future<int> deleteExpired(DateTime now) => (_db.delete(
    _db.refreshTokens,
  )..where((t) => t.expiresAt.isSmallerThanValue(now))).go();

  static RefreshTokenRecord _map(RefreshTokenRow row) => RefreshTokenRecord(
    id: row.id,
    userId: row.userId,
    familyId: row.familyId,
    createdAt: row.createdAt.toUtc(),
    expiresAt: row.expiresAt.toUtc(),
    revokedAt: row.revokedAt?.toUtc(),
    replacedById: row.replacedById,
  );
}
