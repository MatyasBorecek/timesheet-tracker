import 'dart:async';
import 'dart:io';

import 'package:logging/logging.dart';
import 'package:shelf/shelf_io.dart' as shelf_io;
import 'package:stint_api/stint_api.dart';

Future<void> main() async {
  final config = AppConfig.fromEnvironment();
  Logger.root.level = config.logLevel;
  Logger.root.onRecord.listen((r) {
    stdout.writeln(
      '${r.time.toUtc().toIso8601String()} ${r.level.name} [${r.loggerName}] ${r.message}',
    );
    if (r.error != null) stdout.writeln('  ${r.error}');
    if (r.stackTrace != null) stdout.writeln(r.stackTrace);
  });
  final log = Logger('server');

  final app = StintApp.create(
    config: config,
    db: StintDatabase.file(config.dbPath),
  );
  final server = await shelf_io.serve(app.handler, config.host, config.port);
  server.autoCompress = false;
  log.info(
    'Stint API ${config.env.name} listening on http://${server.address.host}:${server.port}',
  );

  final purge = Timer.periodic(const Duration(hours: 6), (_) {
    app.purgeExpiredTokens().catchError(
      (Object e) => log.warning('Token purge failed: $e'),
    );
  });

  final done = Completer<void>();
  final subscriptions = <StreamSubscription<ProcessSignal>>[];
  Future<void> shutdown(ProcessSignal signal) async {
    if (done.isCompleted) return;
    log.info('Received $signal, shutting down');
    purge.cancel();
    await app.hub.close();
    // `HttpServer.close` is typed `Future<void>` but returns a
    // `Future<ServerSocket>` at runtime, which breaks `timeout`'s `onTimeout`
    // type check; the async wrapper gives a genuine `Future<void>`.
    Future<void> closeServer({required bool force}) async {
      await server.close(force: force);
    }

    await closeServer(force: false).timeout(
      const Duration(seconds: 10),
      onTimeout: () {
        log.warning('Graceful close timed out, forcing');
        return closeServer(force: true);
      },
    );
    await app.close();
    log.info('Shutdown complete');
    // Active signal watchers keep the isolate (and so the process) alive.
    for (final s in subscriptions) {
      await s.cancel();
    }
    done.complete();
  }

  subscriptions.add(ProcessSignal.sigint.watch().listen(shutdown));
  if (!Platform.isWindows) {
    subscriptions.add(ProcessSignal.sigterm.watch().listen(shutdown));
  }
  await done.future;
}
