import 'error_code.dart';
import 'json.dart';
import 'local_date.dart';

export 'json.dart' show JsonMap, asJsonMap, formatInstant;

/// One invalid input field (`FieldError` in the contract).
final class FieldError {
  const FieldError(this.field, this.message);

  factory FieldError.fromJson(JsonMap json) =>
      FieldError(json.reqString('field'), json.reqString('message'));

  final String field;
  final String message;

  JsonMap toJson() => {'field': field, 'message': message};

  @override
  String toString() => '$field: $message';

  @override
  bool operator ==(Object other) =>
      other is FieldError && other.field == field && other.message == message;

  @override
  int get hashCode => Object.hash(field, message);
}

/// RFC 7807 problem details with a stable [code].
final class Problem {
  const Problem({
    required this.type,
    required this.title,
    required this.status,
    required this.code,
    this.detail,
    this.errors,
  });

  factory Problem.fromJson(JsonMap json) {
    final rawCode = json.reqString('code');
    final code = ErrorCode.tryParse(rawCode);
    if (code == null) throw FormatException('Unknown error code "$rawCode"');
    return Problem(
      type: json.reqString('type'),
      title: json.reqString('title'),
      status: json.reqInt('status'),
      code: code,
      detail: json.optString('detail'),
      errors: json['errors'] == null
          ? null
          : json.reqObjectList('errors').map(FieldError.fromJson).toList(),
    );
  }

  final String type;
  final String title;
  final int status;
  final ErrorCode code;
  final String? detail;
  final List<FieldError>? errors;

  JsonMap toJson() => {
    'type': type,
    'title': title,
    'status': status,
    'code': code.value,
    if (detail != null) 'detail': detail,
    if (errors != null) 'errors': [for (final e in errors!) e.toJson()],
  };
}

final class User {
  const User({
    required this.id,
    required this.email,
    required this.displayName,
    required this.weeklyTargetMinutes,
    required this.createdAt,
  });

  factory User.fromJson(JsonMap json) => User(
    id: json.reqString('id'),
    email: json.reqString('email'),
    displayName: json.reqString('displayName'),
    weeklyTargetMinutes: json.reqInt('weeklyTargetMinutes'),
    createdAt: json.reqDateTime('createdAt'),
  );

  final String id;
  final String email;
  final String displayName;
  final int weeklyTargetMinutes;
  final DateTime createdAt;

  /// Weekly target for a freshly registered user (40 h).
  static const int defaultWeeklyTargetMinutes = 2400;

  JsonMap toJson() => {
    'id': id,
    'email': email,
    'displayName': displayName,
    'weeklyTargetMinutes': weeklyTargetMinutes,
    'createdAt': formatInstant(createdAt),
  };
}

final class AuthResponse {
  const AuthResponse({
    required this.accessToken,
    required this.expiresIn,
    required this.user,
    this.refreshToken,
  });

  factory AuthResponse.fromJson(JsonMap json) {
    if (json.reqString('tokenType') != 'Bearer') {
      throw const FormatException('"tokenType" must be Bearer');
    }
    return AuthResponse(
      accessToken: json.reqString('accessToken'),
      expiresIn: json.reqInt('expiresIn'),
      refreshToken: json.optString('refreshToken'),
      user: User.fromJson(json.reqObject('user')),
    );
  }

  final String accessToken;

  /// Seconds until [accessToken] expires.
  final int expiresIn;

  /// Present only for native clients.
  final String? refreshToken;
  final User user;

  JsonMap toJson() => {
    'accessToken': accessToken,
    'tokenType': 'Bearer',
    'expiresIn': expiresIn,
    if (refreshToken != null) 'refreshToken': refreshToken,
    'user': user.toJson(),
  };
}

final class Project {
  const Project({
    required this.id,
    required this.name,
    required this.color,
    required this.archived,
    required this.createdAt,
    this.clientName,
  });

  factory Project.fromJson(JsonMap json) => Project(
    id: json.reqString('id'),
    name: json.reqString('name'),
    color: json.reqString('color'),
    clientName: json.optString('clientName'),
    archived: json.reqBool('archived'),
    createdAt: json.reqDateTime('createdAt'),
  );

  final String id;
  final String name;

  /// `#RRGGBB`.
  final String color;
  final String? clientName;
  final bool archived;
  final DateTime createdAt;

  JsonMap toJson() => {
    'id': id,
    'name': name,
    'color': color,
    'clientName': clientName,
    'archived': archived,
    'createdAt': formatInstant(createdAt),
  };
}

enum EntrySource {
  manual,
  timer;

  static EntrySource parse(String value) => values.firstWhere(
    (s) => s.name == value,
    orElse: () => throw FormatException('Unknown entry source "$value"'),
  );
}

/// A block of time on the local 15-minute grid.
final class TimeEntry {
  const TimeEntry({
    required this.id,
    required this.projectId,
    required this.date,
    required this.startMinute,
    required this.durationMinutes,
    required this.note,
    required this.source,
    required this.createdAt,
    required this.updatedAt,
  });

  factory TimeEntry.fromJson(JsonMap json) => TimeEntry(
    id: json.reqString('id'),
    projectId: json.reqString('projectId'),
    date: LocalDate.parse(json.reqString('date')),
    startMinute: json.reqInt('startMinute'),
    durationMinutes: json.reqInt('durationMinutes'),
    note: json.reqString('note'),
    source: EntrySource.parse(json.reqString('source')),
    createdAt: json.reqDateTime('createdAt'),
    updatedAt: json.reqDateTime('updatedAt'),
  );

  final String id;
  final String projectId;
  final LocalDate date;
  final int startMinute;
  final int durationMinutes;
  final String note;
  final EntrySource source;
  final DateTime createdAt;
  final DateTime updatedAt;

  /// Exclusive end, minutes since local midnight (at most 1440).
  int get endMinute => startMinute + durationMinutes;

  JsonMap toJson() => {
    'id': id,
    'projectId': projectId,
    'date': date.toString(),
    'startMinute': startMinute,
    'durationMinutes': durationMinutes,
    'note': note,
    'source': source.name,
    'createdAt': formatInstant(createdAt),
    'updatedAt': formatInstant(updatedAt),
  };
}

/// State of the user's single live timer. When not [running] every other field is null.
final class TimerState {
  const TimerState({
    required this.running,
    this.projectId,
    this.note,
    this.startedAt,
    this.utcOffsetMinutes,
    this.serverTime,
  });

  const TimerState.idle() : this(running: false);

  factory TimerState.fromJson(JsonMap json) {
    if (!json.reqBool('running')) return const TimerState.idle();
    return TimerState(
      running: true,
      projectId: json.reqString('projectId'),
      note: json.reqString('note'),
      startedAt: json.reqDateTime('startedAt'),
      utcOffsetMinutes: json.reqInt('utcOffsetMinutes'),
      serverTime: json.optDateTime('serverTime'),
    );
  }

  final bool running;
  final String? projectId;
  final String? note;
  final DateTime? startedAt;
  final int? utcOffsetMinutes;
  final DateTime? serverTime;

  JsonMap toJson() => {
    'running': running,
    if (running) ...{
      'projectId': projectId,
      'note': note,
      'startedAt': formatInstant(startedAt!),
      'utcOffsetMinutes': utcOffsetMinutes,
      if (serverTime != null) 'serverTime': formatInstant(serverTime!),
    },
  };
}

final class StopTimerResponse {
  const StopTimerResponse({required this.timer, required this.entries});

  factory StopTimerResponse.fromJson(JsonMap json) => StopTimerResponse(
    timer: TimerState.fromJson(json.reqObject('timer')),
    entries: json.reqObjectList('entries').map(TimeEntry.fromJson).toList(),
  );

  final TimerState timer;
  final List<TimeEntry> entries;

  JsonMap toJson() => {
    'timer': timer.toJson(),
    'entries': [for (final e in entries) e.toJson()],
  };
}

final class ProjectMinutes {
  const ProjectMinutes({required this.projectId, required this.minutes});

  factory ProjectMinutes.fromJson(JsonMap json) => ProjectMinutes(
    projectId: json.reqString('projectId'),
    minutes: json.reqInt('minutes'),
  );

  final String projectId;
  final int minutes;

  JsonMap toJson() => {'projectId': projectId, 'minutes': minutes};
}

final class DaySummary {
  const DaySummary({
    required this.date,
    required this.totalMinutes,
    required this.byProject,
  });

  factory DaySummary.fromJson(JsonMap json) => DaySummary(
    date: LocalDate.parse(json.reqString('date')),
    totalMinutes: json.reqInt('totalMinutes'),
    byProject: json
        .reqObjectList('byProject')
        .map(ProjectMinutes.fromJson)
        .toList(),
  );

  final LocalDate date;
  final int totalMinutes;
  final List<ProjectMinutes> byProject;

  JsonMap toJson() => {
    'date': date.toString(),
    'totalMinutes': totalMinutes,
    'byProject': [for (final p in byProject) p.toJson()],
  };
}

final class WeekSummary {
  const WeekSummary({
    required this.weekStart,
    required this.weekEnd,
    required this.totalMinutes,
    required this.targetMinutes,
    required this.days,
    required this.byProject,
  });

  factory WeekSummary.fromJson(JsonMap json) => WeekSummary(
    weekStart: LocalDate.parse(json.reqString('weekStart')),
    weekEnd: LocalDate.parse(json.reqString('weekEnd')),
    totalMinutes: json.reqInt('totalMinutes'),
    targetMinutes: json.reqInt('targetMinutes'),
    days: json.reqObjectList('days').map(DaySummary.fromJson).toList(),
    byProject: json
        .reqObjectList('byProject')
        .map(ProjectMinutes.fromJson)
        .toList(),
  );

  final LocalDate weekStart;

  /// Inclusive (`weekStart + 6 days`).
  final LocalDate weekEnd;
  final int totalMinutes;
  final int targetMinutes;
  final List<DaySummary> days;

  /// Sorted by minutes, descending.
  final List<ProjectMinutes> byProject;

  JsonMap toJson() => {
    'weekStart': weekStart.toString(),
    'weekEnd': weekEnd.toString(),
    'totalMinutes': totalMinutes,
    'targetMinutes': targetMinutes,
    'days': [for (final d in days) d.toJson()],
    'byProject': [for (final p in byProject) p.toJson()],
  };
}

final class ExportJson {
  const ExportJson({
    required this.from,
    required this.to,
    required this.generatedAt,
    required this.entries,
    required this.projects,
  });

  factory ExportJson.fromJson(JsonMap json) => ExportJson(
    from: LocalDate.parse(json.reqString('from')),
    to: LocalDate.parse(json.reqString('to')),
    generatedAt: json.reqDateTime('generatedAt'),
    entries: json.reqObjectList('entries').map(TimeEntry.fromJson).toList(),
    projects: json.reqObjectList('projects').map(Project.fromJson).toList(),
  );

  final LocalDate from;
  final LocalDate to;
  final DateTime generatedAt;
  final List<TimeEntry> entries;
  final List<Project> projects;

  JsonMap toJson() => {
    'from': from.toString(),
    'to': to.toString(),
    'generatedAt': formatInstant(generatedAt),
    'entries': [for (final e in entries) e.toJson()],
    'projects': [for (final p in projects) p.toJson()],
  };
}
