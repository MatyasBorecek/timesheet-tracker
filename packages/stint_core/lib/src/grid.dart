import 'models.dart' show FieldError;

/// Length of one slot of the timesheet grid.
const int slotMinutes = 15;

/// Minutes in a local day; also the exclusive upper bound of any entry end.
const int minutesPerDay = 24 * 60;

/// Number of slots in a day (96).
const int slotsPerDay = minutesPerDay ~/ slotMinutes;

/// Latest possible start of an entry (23:45).
const int maxStartMinute = minutesPerDay - slotMinutes;

bool isOnGrid(int minutes) => minutes % slotMinutes == 0;

/// A half-open range `[start, end)` of minutes since local midnight.
final class MinuteRange {
  const MinuteRange(this.start, this.end)
    : assert(start <= end, 'start must not be after end');

  /// Range from a start minute and a duration.
  const MinuteRange.ofDuration(int start, int durationMinutes)
    : this(start, start + durationMinutes);

  final int start;
  final int end;

  int get length => end - start;
  bool get isEmpty => start >= end;

  bool overlaps(MinuteRange other) => start < other.end && other.start < end;

  @override
  bool operator ==(Object other) =>
      other is MinuteRange && other.start == start && other.end == end;

  @override
  int get hashCode => Object.hash(start, end);

  @override
  String toString() => 'MinuteRange($start, $end)';
}

/// Validates a slot against the grid rules and returns one [FieldError] per violation
/// (empty list = valid). Field names match the contract (`startMinute`, `durationMinutes`).
List<FieldError> validateSlot({
  required int startMinute,
  required int durationMinutes,
}) {
  final errors = <FieldError>[];
  final startOk = startMinute >= 0 && startMinute <= maxStartMinute;
  final durationOk =
      durationMinutes >= slotMinutes && durationMinutes <= minutesPerDay;
  if (!startOk) {
    errors.add(
      const FieldError('startMinute', 'must be between 0 and $maxStartMinute'),
    );
  } else if (!isOnGrid(startMinute)) {
    errors.add(
      const FieldError('startMinute', 'must be a multiple of $slotMinutes'),
    );
  }
  if (!durationOk) {
    errors.add(
      const FieldError(
        'durationMinutes',
        'must be between $slotMinutes and $minutesPerDay',
      ),
    );
  } else if (!isOnGrid(durationMinutes)) {
    errors.add(
      const FieldError('durationMinutes', 'must be a multiple of $slotMinutes'),
    );
  }
  if (startOk && durationOk && startMinute + durationMinutes > minutesPerDay) {
    errors.add(
      const FieldError(
        'durationMinutes',
        'startMinute + durationMinutes must not exceed $minutesPerDay',
      ),
    );
  }
  return errors;
}

/// Whether two slots on the *same date* overlap. Touching slots (one ends where the next
/// starts) do not overlap.
bool slotsOverlap(int startA, int durationA, int startB, int durationB) =>
    MinuteRange.ofDuration(
      startA,
      durationA,
    ).overlaps(MinuteRange.ofDuration(startB, durationB));

/// Parts of [range] not covered by any of [occupied], in ascending order. Adjacent free
/// parts are never merged across an occupied gap; touching occupied ranges leave nothing
/// between them.
List<MinuteRange> subtractRanges(
  MinuteRange range,
  Iterable<MinuteRange> occupied,
) {
  final blockers = occupied.where(range.overlaps).toList()
    ..sort((a, b) => a.start.compareTo(b.start));
  final free = <MinuteRange>[];
  var cursor = range.start;
  for (final block in blockers) {
    if (block.start > cursor) free.add(MinuteRange(cursor, block.start));
    if (block.end > cursor) cursor = block.end;
    if (cursor >= range.end) break;
  }
  if (cursor < range.end) free.add(MinuteRange(cursor, range.end));
  return free;
}

/// Floors [minutes] to the previous slot boundary.
int floorToSlot(int minutes) => (minutes ~/ slotMinutes) * slotMinutes;

/// Formats minutes since midnight as `HH:MM` (`1440` becomes `24:00`, an exclusive end).
String formatMinuteOfDay(int minutes) {
  final h = minutes ~/ 60;
  final m = minutes % 60;
  return '${h.toString().padLeft(2, '0')}:${m.toString().padLeft(2, '0')}';
}
