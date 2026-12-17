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
  String verify(String token) {
    final JWT jwt;
    try {
      jwt = JWT.verify(
        token,
        _key,
        checkExpiresIn: false,
        checkNotBefore: false,
      );
    } on JWTException {
      throw ApiException.unauthorized('The access token is invalid.');
    }
    final payload = jwt.payload;
    if (payload is! Map) {
      throw ApiException.unauthorized('The access token is invalid.');
    }
    final exp = payload['exp'];
    final sub = payload['sub'];
    if (exp is! int || sub is! String || sub.isEmpty) {
      throw ApiException.unauthorized('The access token is invalid.');
    }
    if (_clock().millisecondsSinceEpoch ~/ 1000 >= exp) {
      throw ApiException.tokenExpired();
    }
    return sub;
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
