import 'dart:convert';
import 'dart:math';

import 'package:crypto/crypto.dart';
import 'package:dart_jsonwebtoken/dart_jsonwebtoken.dart';
import 'package:uuid/uuid.dart';

import '../clock.dart';
import '../errors.dart';

/// A freshly signed access token.
class AccessToken {
  const AccessToken(this.token, this.expiresInSeconds);

  final String token;
  final int expiresInSeconds;
}

/// Issues and verifies HS256 access tokens (claims: `sub`, `iat`, `exp`, `jti`)
/// and generates opaque refresh tokens.
class TokenService {
  TokenService({
    required String secret,
    required this.ttl,
    required Clock clock,
  }) : _key = SecretKey(secret),
       _clock = clock;

  final SecretKey _key;
  final Duration ttl;
  final Clock _clock;
  static const _uuid = Uuid();

  AccessToken issue(String userId) {
    final now = _clock();
    final iat = now.millisecondsSinceEpoch ~/ 1000;
    final jwt = JWT(
      {'iat': iat, 'exp': iat + ttl.inSeconds},
      subject: userId,
      jwtId: _uuid.v4(),
    );
    return AccessToken(jwt.sign(_key, noIssueAt: true), ttl.inSeconds);
  }

  /// Returns the user id of a valid token. Expiry is judged against the
  /// injected clock, not the wall clock.
  String verify(String token) => verifyClaims(token).userId;

  /// Like [verify] but also returns the expiry instant, so long-lived
  /// connections can end together with their token.
  ({String userId, DateTime expiresAt}) verifyClaims(String token) {
    ApiException invalid() =>
        ApiException.unauthorized('The access token is invalid.');
    if (_algorithmOf(token) != 'HS256') throw invalid();
    final JWT jwt;
    try {
      jwt = JWT.verify(
        token,
        _key,
        checkExpiresIn: false,
        checkNotBefore: false,
      );
    } on Object {
      // dart_jsonwebtoken rethrows some malformed-token failures as plain
      // `Error`s; every failure to verify is a 401, never a 500.
      throw invalid();
    }
    final payload = jwt.payload;
    if (payload is! Map) throw invalid();
    final exp = payload['exp'];
    final sub = payload['sub'];
    if (exp is! int || sub is! String || sub.isEmpty) throw invalid();
    if (_clock().millisecondsSinceEpoch ~/ 1000 >= exp) {
      throw ApiException.tokenExpired();
    }
    return (
      userId: sub,
      expiresAt: DateTime.fromMillisecondsSinceEpoch(exp * 1000, isUtc: true),
    );
  }

  /// The `alg` header of a compact JWT, or null when it cannot be read.
  static String? _algorithmOf(String token) {
    final parts = token.split('.');
    if (parts.length != 3) return null;
    try {
      final header = jsonDecode(
        utf8.decode(base64Url.decode(base64Url.normalize(parts[0]))),
      );
      if (header is Map && header['alg'] is String) {
        return header['alg'] as String;
      }
    } on Object {
      return null;
    }
    return null;
  }

  /// 256 random bits, URL-safe base64 without padding.
  static String newRefreshToken() {
    final random = Random.secure();
    final bytes = List<int>.generate(32, (_) => random.nextInt(256));
    return base64Url.encode(bytes).replaceAll('=', '');
  }

  /// SHA-256 hex of a refresh token — the only form that is stored.
  static String hashRefreshToken(String token) =>
      sha256.convert(utf8.encode(token)).toString();
}
