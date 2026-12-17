import 'json.dart';
import 'models.dart';

/// Server → client WebSocket event types (`RealtimeEventType` in the contract).
enum RealtimeEventType {
  authOk('auth.ok'),
  timerUpdated('timer.updated'),
  entryCreated('entry.created'),
  entryUpdated('entry.updated'),
  entryDeleted('entry.deleted'),
  projectUpserted('project.upserted'),
  projectDeleted('project.deleted'),
  pong('pong');

  const RealtimeEventType(this.value);

  final String value;

  static RealtimeEventType parse(String value) => values.firstWhere(
    (t) => t.value == value,
    orElse: () => throw FormatException('Unknown event type "$value"'),
  );
}

/// A server → client message. Exactly the payload field matching [type] is set.
final class RealtimeEvent {
  const RealtimeEvent._(
    this.type,
    this.sentAt, {
    this.timer,
    this.entry,
    this.project,
    this.id,
  });

  factory RealtimeEvent.authOk(DateTime sentAt) =>
      RealtimeEvent._(RealtimeEventType.authOk, sentAt);

  factory RealtimeEvent.pong(DateTime sentAt) =>
      RealtimeEvent._(RealtimeEventType.pong, sentAt);

  factory RealtimeEvent.timerUpdated(DateTime sentAt, TimerState timer) =>
      RealtimeEvent._(RealtimeEventType.timerUpdated, sentAt, timer: timer);

  factory RealtimeEvent.entryCreated(DateTime sentAt, TimeEntry entry) =>
      RealtimeEvent._(RealtimeEventType.entryCreated, sentAt, entry: entry);

  factory RealtimeEvent.entryUpdated(DateTime sentAt, TimeEntry entry) =>
      RealtimeEvent._(RealtimeEventType.entryUpdated, sentAt, entry: entry);

  factory RealtimeEvent.entryDeleted(DateTime sentAt, String id) =>
      RealtimeEvent._(RealtimeEventType.entryDeleted, sentAt, id: id);

  factory RealtimeEvent.projectUpserted(DateTime sentAt, Project project) =>
      RealtimeEvent._(
        RealtimeEventType.projectUpserted,
        sentAt,
        project: project,
      );

  factory RealtimeEvent.projectDeleted(DateTime sentAt, String id) =>
      RealtimeEvent._(RealtimeEventType.projectDeleted, sentAt, id: id);

  factory RealtimeEvent.fromJson(JsonMap json) {
    final type = RealtimeEventType.parse(json.reqString('type'));
    final sentAt = json.reqDateTime('sentAt');
    return switch (type) {
      RealtimeEventType.authOk => RealtimeEvent.authOk(sentAt),
      RealtimeEventType.pong => RealtimeEvent.pong(sentAt),
      RealtimeEventType.timerUpdated => RealtimeEvent.timerUpdated(
        sentAt,
        TimerState.fromJson(json.reqObject('timer')),
      ),
      RealtimeEventType.entryCreated => RealtimeEvent.entryCreated(
        sentAt,
        TimeEntry.fromJson(json.reqObject('entry')),
      ),
      RealtimeEventType.entryUpdated => RealtimeEvent.entryUpdated(
        sentAt,
        TimeEntry.fromJson(json.reqObject('entry')),
      ),
      RealtimeEventType.entryDeleted => RealtimeEvent.entryDeleted(
        sentAt,
        json.reqString('id'),
      ),
      RealtimeEventType.projectUpserted => RealtimeEvent.projectUpserted(
        sentAt,
        Project.fromJson(json.reqObject('project')),
      ),
      RealtimeEventType.projectDeleted => RealtimeEvent.projectDeleted(
        sentAt,
        json.reqString('id'),
      ),
    };
  }

  final RealtimeEventType type;
  final DateTime sentAt;
  final TimerState? timer;
  final TimeEntry? entry;
  final Project? project;

  /// Deleted resource id (`entry.deleted`, `project.deleted`).
  final String? id;

  JsonMap toJson() => {
    'type': type.value,
    'sentAt': formatInstant(sentAt),
    if (timer != null) 'timer': timer!.toJson(),
    if (entry != null) 'entry': entry!.toJson(),
    if (project != null) 'project': project!.toJson(),
    if (id != null) 'id': id,
  };
}
