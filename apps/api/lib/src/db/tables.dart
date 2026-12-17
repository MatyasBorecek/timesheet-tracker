import 'package:drift/drift.dart';

/// Registered accounts. `email` is stored trimmed and lower-cased.
@DataClassName('UserRow')
class Users extends Table {
  TextColumn get id => text()();
  TextColumn get email => text().unique()();
  TextColumn get displayName => text()();
  TextColumn get passwordHash => text()();
  IntColumn get weeklyTargetMinutes =>
      integer().withDefault(const Constant(2400))();
  DateTimeColumn get createdAt => dateTime()();

  @override
  Set<Column<Object>> get primaryKey => {id};
}

/// Refresh tokens. Only the SHA-256 of the token is stored. Tokens issued by
/// rotation share a `familyId` so reuse of an old token can revoke the family.
@DataClassName('RefreshTokenRow')
class RefreshTokens extends Table {
  TextColumn get id => text()();
  TextColumn get userId =>
      text().references(Users, #id, onDelete: KeyAction.cascade)();
  TextColumn get familyId => text()();
  TextColumn get tokenHash => text().unique()();
  DateTimeColumn get createdAt => dateTime()();
  DateTimeColumn get expiresAt => dateTime()();
  DateTimeColumn get revokedAt => dateTime().nullable()();
  TextColumn get replacedById => text().nullable()();

  @override
  Set<Column<Object>> get primaryKey => {id};
}

/// Projects. `nameKey` is the case-folded name used for per-user uniqueness.
@DataClassName('ProjectRow')
class Projects extends Table {
  TextColumn get id => text()();
  TextColumn get userId =>
      text().references(Users, #id, onDelete: KeyAction.cascade)();
  TextColumn get name => text()();
  TextColumn get nameKey => text()();
  TextColumn get color => text()();
  TextColumn get clientName => text().nullable()();
  BoolColumn get archived => boolean().withDefault(const Constant(false))();
  DateTimeColumn get createdAt => dateTime()();

  @override
  Set<Column<Object>> get primaryKey => {id};

  @override
  List<Set<Column<Object>>> get uniqueKeys => [
    {userId, nameKey},
  ];
}

/// Booked time. `date` is the local calendar day as `YYYY-MM-DD`.
@DataClassName('TimeEntryRow')
@TableIndex(
  name: 'idx_entries_user_date',
  columns: {#userId, #date, #startMinute},
)
class TimeEntries extends Table {
  TextColumn get id => text()();
  TextColumn get userId =>
      text().references(Users, #id, onDelete: KeyAction.cascade)();
  TextColumn get projectId => text().references(Projects, #id)();
  TextColumn get date => text()();
  IntColumn get startMinute => integer()();
  IntColumn get durationMinutes => integer()();
  TextColumn get note => text().withDefault(const Constant(''))();
  TextColumn get source => text()();
  DateTimeColumn get createdAt => dateTime()();
  DateTimeColumn get updatedAt => dateTime()();

  @override
  Set<Column<Object>> get primaryKey => {id};
}

/// The running timer; at most one row per user.
@DataClassName('RunningTimerRow')
class RunningTimers extends Table {
  TextColumn get userId =>
      text().references(Users, #id, onDelete: KeyAction.cascade)();
  TextColumn get projectId => text().references(Projects, #id)();
  TextColumn get note => text().withDefault(const Constant(''))();
  DateTimeColumn get startedAt => dateTime()();
  IntColumn get utcOffsetMinutes => integer()();

  @override
  Set<Column<Object>> get primaryKey => {userId};
}
