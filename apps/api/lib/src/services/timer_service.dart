import 'package:stint_core/stint_core.dart';
import 'package:uuid/uuid.dart';

import '../clock.dart';
import '../errors.dart';
import '../repositories/entry_repository.dart';
import '../repositories/project_repository.dart';
import '../repositories/timer_repository.dart';
import 'unit_of_work.dart';

class TimerService {
  TimerService({
    required TimerRepository timers,
    required EntryRepository entries,
    required ProjectRepository projects,
    required UnitOfWork unitOfWork,
    required Clock clock,
  }) : _timers = timers,
       _entries = entries,
       _projects = projects,
       _uow = unitOfWork,
       _clock = clock;

  final TimerRepository _timers;
  final EntryRepository _entries;
  final ProjectRepository _projects;
  final UnitOfWork _uow;
  final Clock _clock;
  static const _uuid = Uuid();

  /// Current timer state with a fresh `serverTime`.
  Future<TimerState> get(String userId) async =>
      _state(await _timers.get(userId));

  Future<TimerState> start(
    String userId, {
    required String projectId,
    required String note,
    required int utcOffsetMinutes,
  }) {
    return _uow.run(userId, (events) async {
      if (await _timers.get(userId) != null) {
        throw ApiException.conflict(
          ErrorCode.timerAlreadyRunning,
          'Timer already running',
          'Stop or discard the running timer first.',
        );
      }
      await _requireUsableProject(userId, projectId);
      final timer = RunningTimer(
        projectId: projectId,
        note: note,
        startedAt: _clock(),
        utcOffsetMinutes: utcOffsetMinutes,
      );
      await _timers.insert(userId, timer);
      final state = _state(timer);
      events.add((at) => RealtimeEvent.timerUpdated(at, state));
      return state;
    });
  }

  Future<TimerState> update(String userId, {String? projectId, String? note}) {
    return _uow.run(userId, (events) async {
      final current = await _timers.get(userId);
      if (current == null) throw _notRunning();
      if (projectId != null && projectId != current.projectId) {
        await _requireUsableProject(userId, projectId);
      }
      await _timers.update(userId, projectId: projectId, note: note);
      final state = _state(current.copyWith(projectId: projectId, note: note));
      events.add((at) => RealtimeEvent.timerUpdated(at, state));
      return state;
    });
  }

  /// Discards the timer without booking; idempotent.
  Future<TimerState> discard(String userId) {
    return _uow.run(userId, (events) async {
      if (await _timers.delete(userId)) {
        events.add(
          (at) => RealtimeEvent.timerUpdated(at, const TimerState.idle()),
        );
      }
      return const TimerState.idle();
    });
  }

  /// Stops the timer and books the elapsed time into free 15-minute slots.
  Future<StopTimerResponse> stop(String userId) {
    return _uow.run(userId, (events) async {
      final timer = await _timers.get(userId);
      if (timer == null) throw _notRunning();
      final now = _clock();
      // Look at every date the booking could touch (local dates of start..stop,
      // padded by a day to cover the rounding up to the next slot).
      final offsetMs = timer.utcOffsetMinutes * Duration.millisecondsPerMinute;
      final from = _localDate(
        timer.startedAt.millisecondsSinceEpoch + offsetMs,
      );
      final to = _localDate(now.millisecondsSinceEpoch + offsetMs).addDays(1);
      final occupied = await _entries.occupied(userId, from: from, to: to);
      final slots = bookTimer(
        startedAt: timer.startedAt,
        stoppedAt: now,
        utcOffsetMinutes: timer.utcOffsetMinutes,
        occupied: occupied,
      );
      final booked = <TimeEntry>[];
      for (final slot in slots) {
        final entry = TimeEntry(
          id: _uuid.v4(),
          projectId: timer.projectId,
          date: slot.date,
          startMinute: slot.startMinute,
          durationMinutes: slot.durationMinutes,
          note: timer.note,
          source: EntrySource.timer,
          createdAt: now,
          updatedAt: now,
        );
        await _entries.insert(userId, entry);
        booked.add(entry);
      }
      await _timers.delete(userId);
      events.add(
        (at) => RealtimeEvent.timerUpdated(at, const TimerState.idle()),
      );
      for (final entry in booked) {
        events.add((at) => RealtimeEvent.entryCreated(at, entry));
      }
      return StopTimerResponse(timer: const TimerState.idle(), entries: booked);
    });
  }

  static LocalDate _localDate(int localMillis) => LocalDate.fromEpochDay(
    (localMillis / Duration.millisecondsPerDay).floor(),
  );

  TimerState _state(RunningTimer? timer) =>
      timer == null ? const TimerState.idle() : timer.toState(_clock());

  ApiException _notRunning() => ApiException.conflict(
    ErrorCode.timerNotRunning,
    'Timer not running',
    'There is no running timer.',
  );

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
}
