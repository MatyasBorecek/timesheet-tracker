import 'package:shelf/shelf.dart';
import 'package:shelf_router/shelf_router.dart';
import 'package:stint_core/stint_core.dart';

import 'clock.dart';
import 'config.dart';
import 'db/database.dart';
import 'errors.dart';
import 'http/auth.dart';
import 'http/middleware.dart';
import 'http/responses.dart';
import 'realtime/event_publisher.dart';
import 'realtime/hub.dart';
import 'repositories/entry_repository.dart';
import 'repositories/project_repository.dart';
import 'repositories/refresh_token_repository.dart';
import 'repositories/timer_repository.dart';
import 'repositories/user_repository.dart';
import 'routes/auth_routes.dart';
import 'routes/data_routes.dart';
import 'services/auth_service.dart';
import 'services/entry_service.dart';
import 'services/export_service.dart';
import 'services/password_hasher.dart';
import 'services/project_service.dart';
import 'services/report_service.dart';
import 'services/timer_service.dart';
import 'services/token_service.dart';
import 'services/unit_of_work.dart';

/// API version reported by `/health`.
const apiVersion = '0.1.0';

/// The assembled application: HTTP [handler], realtime [hub] and lifecycle.
class StintApp {
  StintApp._({
    required this.handler,
    required this.hub,
    required AuthService auth,
    required StintDatabase db,
  }) : _auth = auth,
       _db = db;

  /// Wires every layer together. The caller owns nothing but the returned app:
  /// [close] releases the hub and the database.
  factory StintApp.create({
    required AppConfig config,
    required StintDatabase db,
    Clock? clock,
  }) {
    final now = clock ?? systemClock;

    final users = UserRepository(db);
    final refreshTokens = RefreshTokenRepository(db);
    final projects = ProjectRepository(db);
    final entries = EntryRepository(db);
    final timers = TimerRepository(db);

    final tokens = TokenService(
      secret: config.jwtSecret,
      ttl: config.accessTokenTtl,
      clock: now,
    );

    // The hub needs the timer service (snapshot on connect) while the unit of
    // work needs the hub (publishing): break the cycle with a late reference.
    late final RealtimeHub hub;
    final unitOfWork = UnitOfWork(db, _DeferredPublisher(() => hub), now);

    final timerService = TimerService(
      timers: timers,
      entries: entries,
      projects: projects,
      unitOfWork: unitOfWork,
      clock: now,
    );
    hub = RealtimeHub(
      tokens: tokens,
      timers: timerService,
      clock: now,
      authTimeout: config.wsAuthTimeout,
      idleTimeout: config.wsIdleTimeout,
    );

    final auth = AuthService(
      db: db,
      users: users,
      refreshTokens: refreshTokens,
      hasher: PasswordHasher(iterations: config.passwordIterations),
      tokens: tokens,
      config: config,
      clock: now,
    );
    final authenticator = RequestAuthenticator(tokens);

    final router = Router(notFoundHandler: _notFound)
      ..get(
        '$apiPrefix/health',
        (Request _) => ok({'status': 'ok', 'version': apiVersion}),
      )
      ..get('$apiPrefix/ws', hub.handler);
    AuthRoutes(
      auth: auth,
      users: UserService(users),
      authenticator: authenticator,
      config: config,
    ).register(router);
    DataRoutes(
      authenticator: authenticator,
      projects: ProjectService(
        projects: projects,
        timers: timers,
        unitOfWork: unitOfWork,
        clock: now,
      ),
      entries: EntryService(
        entries: entries,
        projects: projects,
        unitOfWork: unitOfWork,
        clock: now,
      ),
      timer: timerService,
      reports: ReportService(entries: entries, users: users),
      exports: ExportService(entries: entries, projects: projects, clock: now),
    ).register(router);

    final handler = const Pipeline()
        .addMiddleware(requestLogging())
        .addMiddleware(cors(config.corsOrigins.toSet()))
        .addMiddleware(errorHandling())
        .addHandler(router.call);

    return StintApp._(handler: handler, hub: hub, auth: auth, db: db);
  }

  final Handler handler;
  final RealtimeHub hub;
  final AuthService _auth;
  final StintDatabase _db;

  /// Deletes expired refresh tokens; call periodically.
  Future<void> purgeExpiredTokens() => _auth.purgeExpiredTokens();

  /// Closes every socket (1000, "server shutting down") and the database.
  Future<void> close() async {
    await hub.close();
    await _db.close();
  }

  static Response _notFound(Request request) =>
      problemResponse(ApiException.notFound('Route'));
}

class _DeferredPublisher implements EventPublisher {
  _DeferredPublisher(this._target);

  final EventPublisher Function() _target;

  @override
  void publish(String userId, RealtimeEvent event) =>
      _target().publish(userId, event);
}
