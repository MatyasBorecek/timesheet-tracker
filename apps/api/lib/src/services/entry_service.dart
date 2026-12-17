import 'package:stint_core/stint_core.dart';
import 'package:uuid/uuid.dart';

import '../clock.dart';
import '../errors.dart';
import '../repositories/entry_repository.dart';
import '../repositories/project_repository.dart';
import 'unit_of_work.dart';

/// Partial update of an entry; null fields are left unchanged.
class EntryPatch {
  const EntryPatch({
    this.projectId,
    this.date,
    this.startMinute,
    this.durationMinutes,
    this.note,
  });

  final String? projectId;
  final LocalDate? date;
  final int? startMinute;
  final int? durationMinutes;
  final String? note;
}

class EntryService {
  EntryService({
    required EntryRepository entries,
    required ProjectRepository projects,
    required UnitOfWork unitOfWork,
    required Clock clock,
  }) : _entries = entries,
       _projects = projects,
       _uow = unitOfWork,
       _clock = clock;

  final EntryRepository _entries;
  final ProjectRepository _projects;
  final UnitOfWork _uow;
  final Clock _clock;
  static const _uuid = Uuid();

  static const maxListDays = 93;

  /// Validates and normalises a `from`/`to` range; [maxDays] is inclusive.
  static void checkRange(LocalDate from, LocalDate to, int maxDays) {
    if (from.isAfter(to)) {
      throw ApiException.validation(const [
        FieldError('from', 'must not be after "to"'),
      ]);
    }
    final days = from.daysUntil(to) + 1;
    if (days > maxDays) {
      throw ApiException.rangeTooLarge(
        'The range may span at most $maxDays days (got $days).',
      );
    }
  }

  Future<List<TimeEntry>> list(
    String userId, {
    required LocalDate from,
    required LocalDate to,
    String? projectId,
  }) {
    checkRange(from, to, maxListDays);
    return _entries.list(userId, from: from, to: to, projectId: projectId);
  }

  Future<TimeEntry> create(
    String userId, {
    required String projectId,
    required LocalDate date,
    required int startMinute,
    required int durationMinutes,
    required String note,
  }) {
    return _uow.run(userId, (events) async {
      await _requireUsableProject(userId, projectId);
      await _requireFree(userId, date, startMinute, durationMinutes);
      final now = _clock();
      final entry = TimeEntry(
        id: _uuid.v4(),
        projectId: projectId,
        date: date,
        startMinute: startMinute,
        durationMinutes: durationMinutes,
        note: note,
        source: EntrySource.manual,
        createdAt: now,
        updatedAt: now,
      );
      await _entries.insert(userId, entry);
      events.add((at) => RealtimeEvent.entryCreated(at, entry));
      return entry;
    });
  }

  Future<TimeEntry> update(String userId, String id, EntryPatch patch) {
    return _uow.run(userId, (events) async {
      final current = await _entries.byId(userId, id);
      if (current == null) throw ApiException.notFound('Entry');
      final startMinute = patch.startMinute ?? current.startMinute;
      final durationMinutes = patch.durationMinutes ?? current.durationMinutes;
      // start + duration must still fit the day even if only one of them changed.
      final slotErrors = validateSlot(
        startMinute: startMinute,
        durationMinutes: durationMinutes,
      );
      if (slotErrors.isNotEmpty) throw ApiException.validation(slotErrors);

      final date = patch.date ?? current.date;
      if (patch.projectId != null && patch.projectId != current.projectId) {
        await _requireUsableProject(userId, patch.projectId!);
      }
      await _requireFree(
        userId,
        date,
        startMinute,
        durationMinutes,
        exceptId: id,
      );
      final updated = TimeEntry(
        id: current.id,
        projectId: patch.projectId ?? current.projectId,
        date: date,
        startMinute: startMinute,
        durationMinutes: durationMinutes,
        note: patch.note ?? current.note,
        source: current.source,
        createdAt: current.createdAt,
        updatedAt: _clock(),
      );
      await _entries.update(userId, updated);
      events.add((at) => RealtimeEvent.entryUpdated(at, updated));
      return updated;
    });
  }

  Future<void> delete(String userId, String id) {
    return _uow.run(userId, (events) async {
      if (!await _entries.delete(userId, id)) {
        throw ApiException.notFound('Entry');
      }
      events.add((at) => RealtimeEvent.entryDeleted(at, id));
    });
  }

  Future<void> _requireUsableProject(String userId, String projectId) async {
    final project = await _projects.byId(userId, projectId);
    if (project == null) throw ApiException.notFound('Project');
    if (project.archived) {
      throw ApiException.conflict(
        ErrorCode.projectArchived,
        'Project archived',
        'Time cannot be booked on an archived project.',
      );
    }
  }

  Future<void> _requireFree(
    String userId,
    LocalDate date,
    int startMinute,
    int durationMinutes, {
    String? exceptId,
  }) async {
    final occupied = await _entries.occupied(
      userId,
      from: date,
      to: date,
      exceptId: exceptId,
    );
    final wanted = MinuteRange.ofDuration(startMinute, durationMinutes);
    if ((occupied[date] ?? const <MinuteRange>[]).any(wanted.overlaps)) {
      throw ApiException.conflict(
        ErrorCode.entryOverlap,
        'Entry overlaps',
        'The slot overlaps an existing entry on $date.',
      );
    }
  }
}
