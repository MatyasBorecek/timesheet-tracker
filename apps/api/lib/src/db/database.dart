import 'dart:io';

import 'package:drift/drift.dart';
import 'package:drift/native.dart';

import 'tables.dart';

part 'database.g.dart';

@DriftDatabase(
  tables: [Users, RefreshTokens, Projects, TimeEntries, RunningTimers],
)
class StintDatabase extends _$StintDatabase {
  StintDatabase(super.executor);

  /// In-memory database (tests).
  StintDatabase.inMemory() : super(NativeDatabase.memory());

  /// File database with WAL journaling (production / dev).
  factory StintDatabase.file(String path) {
    final file = File(path);
    file.parent.createSync(recursive: true);
    return StintDatabase(
      NativeDatabase.createInBackground(
        file,
        setup: (raw) {
          raw.execute('PRAGMA journal_mode = WAL;');
          raw.execute('PRAGMA synchronous = NORMAL;');
          raw.execute('PRAGMA busy_timeout = 5000;');
        },
      ),
    );
  }

  /// Bump together with a migration step in [migration].
  static const currentSchemaVersion = 1;

  @override
  int get schemaVersion => currentSchemaVersion;

  @override
  MigrationStrategy get migration => MigrationStrategy(
    onCreate: (m) => m.createAll(),
    onUpgrade: (m, from, to) async {
      // Add one `if (from < N) { ... }` block per schema version; never
      // edit an earlier block.
    },
    beforeOpen: (details) async {
      await customStatement('PRAGMA foreign_keys = ON');
    },
  );
}
