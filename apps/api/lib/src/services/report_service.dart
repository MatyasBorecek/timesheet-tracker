import 'package:stint_core/stint_core.dart';

import '../errors.dart';
import '../repositories/entry_repository.dart';
import '../repositories/user_repository.dart';

class ReportService {
  ReportService({
    required EntryRepository entries,
    required UserRepository users,
  }) : _entries = entries,
       _users = users;

  final EntryRepository _entries;
  final UserRepository _users;

  /// Summary of the 7 days starting at [weekStart] (always a Monday-agnostic
  /// window: the client chooses the first day of its week).
  Future<WeekSummary> week(String userId, LocalDate weekStart) async {
    final weekEnd = weekStart.addDays(6);
    final user = (await _users.byId(userId))?.user;
    if (user == null) {
      throw ApiException.unauthorized('The account no longer exists.');
    }
    final entries = await _entries.list(userId, from: weekStart, to: weekEnd);

    final perDay = <LocalDate, Map<String, int>>{};
    final perProject = <String, int>{};
    var total = 0;
    for (final e in entries) {
      final day = perDay.putIfAbsent(e.date, () => {});
      day[e.projectId] = (day[e.projectId] ?? 0) + e.durationMinutes;
      perProject[e.projectId] =
          (perProject[e.projectId] ?? 0) + e.durationMinutes;
      total += e.durationMinutes;
    }

    return WeekSummary(
      weekStart: weekStart,
      weekEnd: weekEnd,
      totalMinutes: total,
      targetMinutes: user.weeklyTargetMinutes,
      days: [
        for (var i = 0; i < 7; i++)
          _day(weekStart.addDays(i), perDay[weekStart.addDays(i)] ?? const {}),
      ],
      byProject: _sorted(perProject),
    );
  }

  static DaySummary _day(LocalDate date, Map<String, int> minutes) =>
      DaySummary(
        date: date,
        totalMinutes: minutes.values.fold(0, (a, b) => a + b),
        byProject: _sorted(minutes),
      );

  /// Minutes descending, ties broken by project id for a stable order.
  static List<ProjectMinutes> _sorted(Map<String, int> minutes) {
    final list = [
      for (final e in minutes.entries)
        ProjectMinutes(projectId: e.key, minutes: e.value),
    ];
    list.sort((a, b) {
      final byMinutes = b.minutes.compareTo(a.minutes);
      return byMinutes != 0 ? byMinutes : a.projectId.compareTo(b.projectId);
    });
    return list;
  }
}
