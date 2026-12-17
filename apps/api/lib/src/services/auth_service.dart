import 'package:sqlite3/sqlite3.dart' show SqliteException;
import 'package:stint_core/stint_core.dart';
import 'package:uuid/uuid.dart';

import '../clock.dart';
import '../config.dart';
import '../db/database.dart';
import '../errors.dart';
import '../http/validation.dart';
import '../repositories/refresh_token_repository.dart';
import '../repositories/user_repository.dart';
import 'password_hasher.dart';
import 'token_service.dart';

/// Result of register / login / refresh. [refreshToken] is the raw token — it
/// goes into the cookie (web) or the response body (native).
class AuthResult {
  const AuthResult({
    required this.user,
    required this.accessToken,
    required this.expiresIn,
    required this.refreshToken,
  });

  final User user;
  final String accessToken;
  final int expiresIn;
  final String refreshToken;
}

class AuthService {
  AuthService({
    required StintDatabase db,
    required UserRepository users,
    required RefreshTokenRepository refreshTokens,
    required PasswordHasher hasher,
    required TokenService tokens,
    required AppConfig config,
    required Clock clock,
  }) : _db = db,
       _users = users,
       _refreshTokens = refreshTokens,
       _hasher = hasher,
       _tokens = tokens,
       _config = config,
       _clock = clock;

  final StintDatabase _db;
  final UserRepository _users;
  final RefreshTokenRepository _refreshTokens;
  final PasswordHasher _hasher;
  final TokenService _tokens;
  final AppConfig _config;
  final Clock _clock;
  static const _uuid = Uuid();

  /// Hash verified for unknown emails so timing does not reveal registration.
  late final Future<String> _dummyHash = _hasher.hash('not-a-real-password');

  static final _emailPattern = RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$');

  static String normaliseEmail(String email) => email.trim().toLowerCase();

  Future<AuthResult> register({
    required String email,
    required String password,
    required String displayName,
  }) async {
    final errors = <FieldError>[];
    final normalised = normaliseEmail(email);
    if (normalised.length > 254 || !_emailPattern.hasMatch(normalised)) {
      errors.add(
        const FieldError(
          'email',
          'must be a valid email address (max 254 characters)',
        ),
      );
    }
    final passwordLength = password.runes.length;
    if (passwordLength < 10 || passwordLength > 128) {
      errors.add(
        const FieldError('password', 'must be between 10 and 128 characters'),
      );
    }
    final name = displayName.trim();
    if (name.runes.isEmpty || name.runes.length > 60) {
      errors.add(
        const FieldError('displayName', 'must be between 1 and 60 characters'),
      );
    }
    if (errors.isNotEmpty) throw ApiException.validation(errors);

    final passwordHash = await _hasher.hash(password);
    final now = _clock();
    final user = User(
      id: _uuid.v4(),
      email: normalised,
      displayName: name,
      weeklyTargetMinutes: User.defaultWeeklyTargetMinutes,
      createdAt: now,
    );
    try {
      return await _db.transaction(() async {
        if (await _users.emailExists(normalised)) throw _emailTaken();
        await _users.insert(UserRecord(user, passwordHash));
        return _issue(user, familyId: _uuid.v4());
      });
    } on SqliteException catch (e) {
      // Lost a race against a concurrent registration of the same email.
      if (e.extendedResultCode == 2067 || e.extendedResultCode == 1555) {
        throw _emailTaken();
      }
      rethrow;
    }
  }

  Future<AuthResult> login({
    required String email,
    required String password,
  }) async {
    final record = await _users.byEmail(normaliseEmail(email));
    final stored = record?.passwordHash ?? await _dummyHash;
    final ok = await _hasher.verify(password, stored);
    if (record == null || !ok) throw ApiException.invalidCredentials();
    return _db.transaction(() => _issue(record.user, familyId: _uuid.v4()));
  }

  /// Rotates [rawToken]. Replaying a revoked token revokes its whole family
  /// (theft detection), except inside the short grace window after rotation.
  Future<AuthResult> refresh(String? rawToken) async {
    if (rawToken == null || rawToken.isEmpty) {
      throw ApiException.unauthorized('No refresh token was presented.');
    }
    final hash = TokenService.hashRefreshToken(rawToken);
    // Revocation must survive the error thrown for it, so the transaction
    // returns a decision instead of throwing.
    final outcome = await _db.transaction<Object>(() async {
      final now = _clock();
      final token = await _refreshTokens.byHash(hash);
      if (token == null) return _RefreshRejected();
      if (!token.expiresAt.isAfter(now)) return _RefreshRejected();
      if (token.isRevoked) {
        if (await _withinGrace(token, now)) {
          final user = (await _users.byId(token.userId))?.user;
          if (user == null) return _RefreshRejected();
          return _issue(user, familyId: token.familyId);
        }
        await _refreshTokens.revokeFamily(token.familyId, now);
        return _RefreshRejected();
      }
      final user = (await _users.byId(token.userId))?.user;
      if (user == null) return _RefreshRejected();
      final result = await _issue(
        user,
        familyId: token.familyId,
        replacing: token.id,
      );
      return result;
    });
    if (outcome is AuthResult) return outcome;
    throw ApiException.unauthorized(
      'The refresh token is invalid or has expired.',
    );
  }

  /// Revokes the family of [rawToken]; unknown or missing tokens are ignored.
  Future<void> logout(String? rawToken) async {
    if (rawToken == null || rawToken.isEmpty) return;
    await _db.transaction(() async {
      final token = await _refreshTokens.byHash(
        TokenService.hashRefreshToken(rawToken),
      );
      if (token != null) {
        await _refreshTokens.revokeFamily(token.familyId, _clock());
      }
    });
  }

  /// Housekeeping: drops expired refresh tokens.
  Future<int> purgeExpiredTokens() => _refreshTokens.deleteExpired(_clock());

  Future<bool> _withinGrace(RefreshTokenRecord token, DateTime now) async {
    final replacedById = token.replacedById;
    final revokedAt = token.revokedAt;
    if (replacedById == null || revokedAt == null) return false;
    if (now.difference(revokedAt) > _config.refreshReuseGrace) return false;
    final replacement = await _refreshTokens.byId(replacedById);
    return replacement != null && !replacement.isRevoked;
  }

  Future<AuthResult> _issue(
    User user, {
    required String familyId,
    String? replacing,
  }) async {
    final now = _clock();
    final raw = TokenService.newRefreshToken();
    final id = _uuid.v4();
    await _refreshTokens.insert(
      id: id,
      userId: user.id,
      familyId: familyId,
      tokenHash: TokenService.hashRefreshToken(raw),
      createdAt: now,
      expiresAt: now.add(_config.refreshTokenTtl),
    );
    if (replacing != null) {
      await _refreshTokens.markRotated(replacing, replacedById: id, at: now);
    }
    final access = _tokens.issue(user.id);
    return AuthResult(
      user: user,
      accessToken: access.token,
      expiresIn: access.expiresInSeconds,
      refreshToken: raw,
    );
  }

  ApiException _emailTaken() => ApiException.conflict(
    ErrorCode.emailTaken,
    'Email already registered',
    'An account with this email already exists.',
  );
}

class _RefreshRejected {}

/// Profile updates for the signed-in user.
class UserService {
  UserService(this._users);

  final UserRepository _users;

  Future<User> get(String userId) async {
    final record = await _users.byId(userId);
    if (record == null) {
      throw ApiException.unauthorized('The account no longer exists.');
    }
    return record.user;
  }

  Future<User> update(
    String userId, {
    String? displayName,
    int? weeklyTargetMinutes,
  }) async {
    final updated = await _users.update(
      userId,
      displayName: displayName,
      weeklyTargetMinutes: weeklyTargetMinutes,
    );
    if (updated == null) {
      throw ApiException.unauthorized('The account no longer exists.');
    }
    return updated;
  }
}

/// Request-body parsing for the auth and profile endpoints lives in the routers;
/// this helper keeps the UUID check shared.
bool isValidId(String id) => isUuid(id);
