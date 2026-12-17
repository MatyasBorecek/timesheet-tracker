/// Source of "now"; injected so tests can control time.
typedef Clock = DateTime Function();

/// The system clock: UTC, truncated to milliseconds (wire precision).
DateTime systemClock() {
  final now = DateTime.now().toUtc();
  return DateTime.fromMillisecondsSinceEpoch(
    now.millisecondsSinceEpoch,
    isUtc: true,
  );
}
