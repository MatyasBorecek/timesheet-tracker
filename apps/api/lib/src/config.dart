import 'dart:io';

import 'package:logging/logging.dart';

/// Runtime configuration, read from environment variables (see `apps/api/CLAUDE.md`).
class AppConfig {
  const AppConfig({
    this.env = AppEnv.dev,
    this.host = '127.0.0.1',
    this.port = 8080,
    this.dbPath = 'data/stint.db',
    this.jwtSecret = devJwtSecret,
    this.corsOrigins = const ['http://localhost:4200'],
    this.cookieSecure = false,
    this.logLevel = Level.INFO,
    this.accessTokenTtl = const Duration(minutes: 15),
    this.refreshTokenTtl = const Duration(days: 30),
    this.refreshReuseGrace = const Duration(seconds: 10),
    this.passwordIterations = 210000,
    this.wsAuthTimeout = const Duration(seconds: 5),
    this.wsIdleTimeout = const Duration(seconds: 60),
  });

  /// Reads configuration from [environment]; throws [StateError] on unsafe production setup.
  factory AppConfig.fromEnvironment([Map<String, String>? environment]) {
    final e = environment ?? Platform.environment;
    final env = AppEnv.parse(e['STINT_ENV']);
    final isProd = env == AppEnv.prod;
    final secret = e['STINT_JWT_SECRET'];
    if (isProd &&
        (secret == null || secret == devJwtSecret || secret.length < 32)) {
      throw StateError(
        'STINT_JWT_SECRET must be set to a random value of at least 32 characters '
        'when STINT_ENV=prod.',
      );
    }
    final origins = e['STINT_CORS_ORIGINS'];
    return AppConfig(
      env: env,
      host: e['STINT_HOST'] ?? '127.0.0.1',
      port: int.tryParse(e['PORT'] ?? '') ?? 8080,
      dbPath: e['STINT_DB_PATH'] ?? 'data/stint.db',
      jwtSecret: secret ?? devJwtSecret,
      corsOrigins: origins == null
          ? (isProd ? const [] : const ['http://localhost:4200'])
          : origins
                .split(',')
                .map((o) => o.trim())
                .where((o) => o.isNotEmpty)
                .toList(),
      cookieSecure: switch (e['STINT_COOKIE_SECURE']?.toLowerCase()) {
        'true' || '1' => true,
        'false' || '0' => false,
        _ => isProd,
      },
      logLevel: _level(e['STINT_LOG_LEVEL']),
    );
  }

  /// Obviously-insecure default used outside production only.
  static const devJwtSecret = 'dev-only-insecure-secret-change-me-0123456789';

  final AppEnv env;
  final String host;
  final int port;
  final String dbPath;
  final String jwtSecret;
  final List<String> corsOrigins;
  final bool cookieSecure;
  final Level logLevel;
  final Duration accessTokenTtl;
  final Duration refreshTokenTtl;

  /// Window in which a just-rotated refresh token may be replayed (concurrent tabs).
  final Duration refreshReuseGrace;

  /// PBKDF2-HMAC-SHA256 iterations (OWASP: >= 210 000). Lowered only in tests.
  final int passwordIterations;
  final Duration wsAuthTimeout;
  final Duration wsIdleTimeout;

  bool get isProd => env == AppEnv.prod;

  AppConfig copyWith({
    AppEnv? env,
    String? jwtSecret,
    List<String>? corsOrigins,
    bool? cookieSecure,
    Duration? accessTokenTtl,
    Duration? refreshTokenTtl,
    Duration? refreshReuseGrace,
    int? passwordIterations,
    Duration? wsAuthTimeout,
    Duration? wsIdleTimeout,
  }) => AppConfig(
    env: env ?? this.env,
    host: host,
    port: port,
    dbPath: dbPath,
    jwtSecret: jwtSecret ?? this.jwtSecret,
    corsOrigins: corsOrigins ?? this.corsOrigins,
    cookieSecure: cookieSecure ?? this.cookieSecure,
    logLevel: logLevel,
    accessTokenTtl: accessTokenTtl ?? this.accessTokenTtl,
    refreshTokenTtl: refreshTokenTtl ?? this.refreshTokenTtl,
    refreshReuseGrace: refreshReuseGrace ?? this.refreshReuseGrace,
    passwordIterations: passwordIterations ?? this.passwordIterations,
    wsAuthTimeout: wsAuthTimeout ?? this.wsAuthTimeout,
    wsIdleTimeout: wsIdleTimeout ?? this.wsIdleTimeout,
  );

  static Level _level(String? name) {
    if (name == null) return Level.INFO;
    final wanted = name.toUpperCase();
    for (final level in Level.LEVELS) {
      if (level.name == wanted) return level;
    }
    return Level.INFO;
  }
}

enum AppEnv {
  dev,
  prod,
  test;

  static AppEnv parse(String? value) => switch (value?.toLowerCase()) {
    'prod' || 'production' => AppEnv.prod,
    'test' => AppEnv.test,
    _ => AppEnv.dev,
  };
}
