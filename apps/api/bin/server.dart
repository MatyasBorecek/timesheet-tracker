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
  Future<void> shutdown(ProcessSignal signal) async {
    if (done.isCompleted) return;
    log.info('Received $signal, shutting down');
    purge.cancel();
    await app.hub.close();
    await server
        .close(force: false)
        .timeout(
          const Duration(seconds: 10),
          onTimeout: () {
            return server.close(force: true);
          },
        );
    await app.close();
    done.complete();
  }

  ProcessSignal.sigint.watch().listen(shutdown);
  if (!Platform.isWindows) ProcessSignal.sigterm.watch().listen(shutdown);
  await done.future;
}
