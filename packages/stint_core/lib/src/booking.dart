import 'dart:math' show max;

import 'grid.dart';
import 'local_date.dart';

/// One slot produced by [bookTimer]; the caller turns it into a `source: timer` entry.
final class BookedSlot {
  const BookedSlot(this.date, this.startMinute, this.durationMinutes);

  final LocalDate date;
  final int startMinute;
  final int durationMinutes;

  int get endMinute => startMinute + durationMinutes;

  @override
  bool operator ==(Object other) =>
      other is BookedSlot &&
      other.date == date &&
      other.startMinute == startMinute &&
      other.durationMinutes == durationMinutes;

  @override
  int get hashCode => Object.hash(date, startMinute, durationMinutes);

  @override
  String toString() => 'BookedSlot($date, $startMinute, +$durationMinutes)';
}

/// Maps a stopped live timer onto the 15-minute grid (ARCHITECTURE §6.3):
///
/// 1. Local start = [startedAt] shifted by [utcOffsetMinutes], floored to 15 minutes.
/// 2. Duration = real elapsed time rounded to the nearest 15 minutes (half rounds up),
///    at least 15.
/// 3. The span is split at local midnight(s).
/// 4. Slots in [occupied] (minutes already booked per local date) are skipped, so the
///    result has 0..n slots, ascending, and never overlaps existing entries. A day whose
///    part of the span is split by an occupied block yields one slot per free gap.
///
/// [stoppedAt] before [startedAt] (clock skew) counts as zero elapsed time.
List<BookedSlot> bookTimer({
  required DateTime startedAt,
  required DateTime stoppedAt,
  required int utcOffsetMinutes,
  Map<LocalDate, List<MinuteRange>> occupied = const {},
}) {
  if (utcOffsetMinutes < -840 || utcOffsetMinutes > 840) {
    throw RangeError.range(utcOffsetMinutes, -840, 840, 'utcOffsetMinutes');
  }

  final startLocalMinutes = _floorDiv(
    startedAt.toUtc().millisecondsSinceEpoch +
        utcOffsetMinutes * Duration.millisecondsPerMinute,
    Duration.millisecondsPerMinute,
  );
  final spanStart = _floorDiv(startLocalMinutes, slotMinutes) * slotMinutes;

  final elapsedMs = stoppedAt.difference(startedAt).inMilliseconds;
  const slotMs = slotMinutes * Duration.millisecondsPerMinute;
  final slots = elapsedMs <= 0
      ? 1
      : max(1, (elapsedMs + slotMs ~/ 2) ~/ slotMs);
  final spanEnd = spanStart + slots * slotMinutes;

  final result = <BookedSlot>[];
  var cursor = spanStart;
  while (cursor < spanEnd) {
    final day = _floorDiv(cursor, minutesPerDay);
    final dayStart = day * minutesPerDay;
    final segmentEnd = spanEnd < dayStart + minutesPerDay
        ? spanEnd
        : dayStart + minutesPerDay;
    final date = LocalDate.fromEpochDay(day);
    final segment = MinuteRange(cursor - dayStart, segmentEnd - dayStart);
    for (final free in subtractRanges(segment, occupied[date] ?? const [])) {
      result.add(BookedSlot(date, free.start, free.length));
    }
    cursor = segmentEnd;
  }
  return result;
}

int _floorDiv(int a, int b) {
  final q = a ~/ b;
  return (a % b != 0 && (a < 0) != (b < 0)) ? q - 1 : q;
}
