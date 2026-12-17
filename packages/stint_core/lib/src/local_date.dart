/// A calendar date without time zone (`YYYY-MM-DD`), the unit entries are stored on.
///
/// Backed by days since the Unix epoch, so arithmetic is free of DST and time-zone traps.
final class LocalDate implements Comparable<LocalDate> {
  /// Creates a date from its parts; throws [ArgumentError] if it does not exist
  /// (e.g. `2026-02-30`).
  factory LocalDate(int year, int month, int day) {
    final date = tryCreate(year, month, day);
    if (date == null) {
      throw ArgumentError('Not a valid calendar date: $year-$month-$day');
    }
    return date;
  }

  const LocalDate._(this.epochDay);

  /// Days since 1970-01-01 (negative before).
  factory LocalDate.fromEpochDay(int epochDay) = LocalDate._;

  /// The calendar day of [dateTime] as seen by its own fields (no zone conversion).
  factory LocalDate.fromDateTime(DateTime dateTime) =>
      LocalDate(dateTime.year, dateTime.month, dateTime.day);

  /// Returns `null` when the parts do not form an existing date in years 0..9999.
  static LocalDate? tryCreate(int year, int month, int day) {
    if (year < 0 || year > 9999) return null;
    final utc = DateTime.utc(year, month, day);
    if (utc.year != year || utc.month != month || utc.day != day) return null;
    return LocalDate._(
      utc.millisecondsSinceEpoch ~/ Duration.millisecondsPerDay,
    );
  }

  static final RegExp _pattern = RegExp(r'^(\d{4})-(\d{2})-(\d{2})$');

  /// Parses strict `YYYY-MM-DD`; returns `null` for anything else.
  static LocalDate? tryParse(String text) {
    final match = _pattern.firstMatch(text);
    if (match == null) return null;
    return tryCreate(
      int.parse(match.group(1)!),
      int.parse(match.group(2)!),
      int.parse(match.group(3)!),
    );
  }

  /// Like [tryParse] but throws [FormatException].
  factory LocalDate.parse(String text) {
    final date = tryParse(text);
    if (date == null) throw FormatException('Not a YYYY-MM-DD date', text);
    return date;
  }

  final int epochDay;

  DateTime get _utc => DateTime.fromMillisecondsSinceEpoch(
    epochDay * Duration.millisecondsPerDay,
    isUtc: true,
  );

  int get year => _utc.year;
  int get month => _utc.month;
  int get day => _utc.day;

  /// ISO weekday, Monday = 1 ... Sunday = 7.
  int get weekday => _utc.weekday;

  LocalDate addDays(int days) => LocalDate._(epochDay + days);

  /// Signed number of days from this date to [other].
  int daysUntil(LocalDate other) => other.epochDay - epochDay;

  bool isBefore(LocalDate other) => epochDay < other.epochDay;
  bool isAfter(LocalDate other) => epochDay > other.epochDay;

  @override
  int compareTo(LocalDate other) => epochDay.compareTo(other.epochDay);

  @override
  bool operator ==(Object other) =>
      other is LocalDate && other.epochDay == epochDay;

  @override
  int get hashCode => epochDay.hashCode;

  @override
  String toString() {
    final u = _utc;
    return '${u.year.toString().padLeft(4, '0')}-'
        '${u.month.toString().padLeft(2, '0')}-'
        '${u.day.toString().padLeft(2, '0')}';
  }
}
