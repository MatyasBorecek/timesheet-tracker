import 'package:stint_core/stint_core.dart';
import 'package:test/test.dart';

DateTime t(int y, int mo, int d, int h, int mi, [int s = 0]) =>
    DateTime.utc(y, mo, d, h, mi, s);

BookedSlot slot(String date, int start, int duration) =>
    BookedSlot(LocalDate.parse(date), start, duration);

void main() {
  group('rounding and flooring (offset 0, same day)', () {
    // name, start, stop, expected
    final cases = <(String, DateTime, DateTime, List<BookedSlot>)>[
      (
        'exact grid span',
        t(2026, 12, 17, 10, 0),
        t(2026, 12, 17, 10, 30),
        [slot('2026-12-17', 600, 30)],
      ),
      (
        'start floors down, duration rounds to nearest',
        t(2026, 12, 17, 10, 7),
        t(2026, 12, 17, 10, 20), // 13 min -> 15
        [slot('2026-12-17', 600, 15)],
      ),
      (
        'start 10:14:59 floors to 10:00',
        t(2026, 12, 17, 10, 14, 59),
        t(2026, 12, 17, 10, 44, 59),
        [slot('2026-12-17', 600, 30)],
      ),
      (
        'zero elapsed -> minimum 15',
        t(2026, 12, 17, 10, 0),
        t(2026, 12, 17, 10, 0),
        [slot('2026-12-17', 600, 15)],
      ),
      (
        'stop before start (skew) -> minimum 15',
        t(2026, 12, 17, 10, 0),
        t(2026, 12, 17, 9, 59),
        [slot('2026-12-17', 600, 15)],
      ),
      (
        '1 second -> 15',
        t(2026, 12, 17, 10, 0),
        t(2026, 12, 17, 10, 0, 1),
        [slot('2026-12-17', 600, 15)],
      ),
      (
        '7m29s rounds down to minimum 15',
        t(2026, 12, 17, 10, 0),
        t(2026, 12, 17, 10, 7, 29),
        [slot('2026-12-17', 600, 15)],
      ),
      (
        '22m29s rounds down to 15',
        t(2026, 12, 17, 10, 0),
        t(2026, 12, 17, 10, 22, 29),
        [slot('2026-12-17', 600, 15)],
      ),
      (
        '22m30s rounds up to 30 (half up)',
        t(2026, 12, 17, 10, 0),
        t(2026, 12, 17, 10, 22, 30),
        [slot('2026-12-17', 600, 30)],
      ),
      (
        '37m29s -> 30',
        t(2026, 12, 17, 10, 0),
        t(2026, 12, 17, 10, 37, 29),
        [slot('2026-12-17', 600, 30)],
      ),
      (
        '37m30s -> 45',
        t(2026, 12, 17, 10, 0),
        t(2026, 12, 17, 10, 37, 30),
        [slot('2026-12-17', 600, 45)],
      ),
      (
        'one hour',
        t(2026, 12, 17, 8, 0),
        t(2026, 12, 17, 9, 0),
        [slot('2026-12-17', 480, 60)],
      ),
      (
        'whole working day',
        t(2026, 12, 17, 8, 0),
        t(2026, 12, 17, 16, 0),
        [slot('2026-12-17', 480, 480)],
      ),
      (
        'fills the day up to midnight exactly',
        t(2026, 12, 17, 23, 0),
        t(2026, 12, 17, 23, 59, 59),
        [slot('2026-12-17', 1380, 60)],
      ),
      (
        'starts at 00:00',
        t(2026, 12, 17, 0, 0),
        t(2026, 12, 17, 0, 15),
        [slot('2026-12-17', 0, 15)],
      ),
    ];
    for (final (name, start, stop, expected) in cases) {
      test(name, () {
        expect(
          bookTimer(startedAt: start, stoppedAt: stop, utcOffsetMinutes: 0),
          expected,
        );
      });
    }
  });

  group('utc offset', () {
    test('positive offset shifts local start (Prague winter, +60)', () {
      final slots = bookTimer(
        startedAt: t(2026, 12, 17, 9, 0),
        stoppedAt: t(2026, 12, 17, 10, 0),
        utcOffsetMinutes: 60,
      );
      expect(slots, [slot('2026-12-17', 600, 60)]);
    });

    test('offset moves the local date forward (+05:30 at 20:00Z)', () {
      final slots = bookTimer(
        startedAt: t(2026, 12, 17, 20, 0),
        stoppedAt: t(2026, 12, 17, 20, 30),
        utcOffsetMinutes: 330,
      );
      expect(slots, [slot('2026-12-18', 90, 30)]);
    });

    test('negative offset moves the local date back (-05:00 at 02:00Z)', () {
      final slots = bookTimer(
        startedAt: t(2026, 12, 17, 2, 0),
        stoppedAt: t(2026, 12, 17, 2, 45),
        utcOffsetMinutes: -300,
      );
      expect(slots, [slot('2026-12-16', 1260, 45)]);
    });

    test('half-hour offset floors to the grid on local time', () {
      // 10:10Z + 05:30 = 15:40 local -> floors to 15:30.
      final slots = bookTimer(
        startedAt: t(2026, 12, 17, 10, 10),
        stoppedAt: t(2026, 12, 17, 10, 40),
        utcOffsetMinutes: 330,
      );
      expect(slots, [slot('2026-12-17', 930, 30)]);
    });

    test('extreme offsets are accepted', () {
      for (final offset in [-840, 840]) {
        expect(
          bookTimer(
            startedAt: t(2026, 12, 17, 12, 0),
            stoppedAt: t(2026, 12, 17, 12, 15),
            utcOffsetMinutes: offset,
          ),
          hasLength(1),
        );
      }
    });

    test('offset outside -840..840 throws', () {
      for (final offset in [-841, 841]) {
        expect(
          () => bookTimer(
            startedAt: t(2026, 12, 17, 12, 0),
            stoppedAt: t(2026, 12, 17, 12, 15),
            utcOffsetMinutes: offset,
          ),
          throwsRangeError,
        );
      }
    });

    test(
      'instants given in a local DateTime are treated by their UTC moment',
      () {
        final localStart = DateTime.utc(2026, 12, 17, 9, 0).toLocal();
        final slots = bookTimer(
          startedAt: localStart,
          stoppedAt: localStart.add(const Duration(hours: 1)),
          utcOffsetMinutes: 60,
        );
        expect(slots, [slot('2026-12-17', 600, 60)]);
      },
    );
  });

  group('midnight split', () {
    test('span crossing local midnight yields one slot per day', () {
      final slots = bookTimer(
        startedAt: t(2026, 12, 17, 23, 30),
        stoppedAt: t(2026, 12, 18, 0, 30),
        utcOffsetMinutes: 0,
      );
      expect(slots, [slot('2026-12-17', 1410, 30), slot('2026-12-18', 0, 30)]);
    });

    test('floored start 23:45 + 45 min rounded span', () {
      final slots = bookTimer(
        startedAt: t(2026, 12, 17, 23, 50),
        stoppedAt: t(2026, 12, 18, 0, 30), // 40 min -> 45
        utcOffsetMinutes: 0,
      );
      expect(slots, [slot('2026-12-17', 1425, 15), slot('2026-12-18', 0, 30)]);
    });

    test('midnight split follows the local offset, not UTC midnight', () {
      // 22:30Z..23:30Z is 23:30..00:30 local at +60.
      final slots = bookTimer(
        startedAt: t(2026, 12, 17, 22, 30),
        stoppedAt: t(2026, 12, 17, 23, 30),
        utcOffsetMinutes: 60,
      );
      expect(slots, [slot('2026-12-17', 1410, 30), slot('2026-12-18', 0, 30)]);
    });

    test('forgotten timer spanning three days', () {
      final slots = bookTimer(
        startedAt: t(2026, 12, 17, 22, 0),
        stoppedAt: t(2026, 12, 19, 2, 0),
        utcOffsetMinutes: 0,
      );
      expect(slots, [
        slot('2026-12-17', 1320, 120),
        slot('2026-12-18', 0, 1440),
        slot('2026-12-19', 0, 120),
      ]);
    });

    test('crosses year end', () {
      final slots = bookTimer(
        startedAt: t(2026, 12, 31, 23, 45),
        stoppedAt: t(2027, 1, 1, 0, 15),
        utcOffsetMinutes: 0,
      );
      expect(slots, [slot('2026-12-31', 1425, 15), slot('2027-01-01', 0, 15)]);
    });

    test('before 1970 (negative epoch) still floors correctly', () {
      final slots = bookTimer(
        startedAt: DateTime.utc(1969, 12, 31, 23, 50),
        stoppedAt: DateTime.utc(1970, 1, 1, 0, 20), // 30 min
        utcOffsetMinutes: 0,
      );
      expect(slots, [slot('1969-12-31', 1425, 15), slot('1970-01-01', 0, 15)]);
    });
  });

  group('skipping occupied slots', () {
    final day = LocalDate(2026, 12, 17);
    final start = t(2026, 12, 17, 10, 0);
    final stop = t(2026, 12, 17, 12, 0); // 600..720

    List<BookedSlot> book(Map<LocalDate, List<MinuteRange>> occupied) =>
        bookTimer(
          startedAt: start,
          stoppedAt: stop,
          utcOffsetMinutes: 0,
          occupied: occupied,
        );

    test('nothing occupied', () {
      expect(book({}), [slot('2026-12-17', 600, 120)]);
    });

    test('occupied on another date is ignored', () {
      expect(
        book({
          LocalDate(2026, 12, 18): [const MinuteRange(0, 1440)],
        }),
        [slot('2026-12-17', 600, 120)],
      );
    });

    test('block in the middle splits into two entries', () {
      expect(
        book({
          day: [const MinuteRange(630, 660)],
        }),
        [slot('2026-12-17', 600, 30), slot('2026-12-17', 660, 60)],
      );
    });

    test('head occupied', () {
      expect(
        book({
          day: [const MinuteRange(540, 650)],
        }),
        [slot('2026-12-17', 650, 70)],
      );
    });

    test('tail occupied', () {
      expect(
        book({
          day: [const MinuteRange(690, 800)],
        }),
        [slot('2026-12-17', 600, 90)],
      );
    });

    test('fully occupied yields no entries', () {
      expect(
        book({
          day: [const MinuteRange(0, 1440)],
        }),
        isEmpty,
      );
    });

    test('exactly covered yields no entries', () {
      expect(
        book({
          day: [const MinuteRange(600, 720)],
        }),
        isEmpty,
      );
    });

    test('several blocks leave several gaps in ascending order', () {
      expect(
        book({
          day: [const MinuteRange(690, 705), const MinuteRange(615, 630)],
        }),
        [
          slot('2026-12-17', 600, 15),
          slot('2026-12-17', 630, 60),
          slot('2026-12-17', 705, 15),
        ],
      );
    });

    test('occupied block adjacent to the span does not shrink it', () {
      expect(
        book({
          day: [const MinuteRange(540, 600), const MinuteRange(720, 780)],
        }),
        [slot('2026-12-17', 600, 120)],
      );
    });

    test('midnight split with the first day fully occupied', () {
      final slots = bookTimer(
        startedAt: t(2026, 12, 17, 23, 0),
        stoppedAt: t(2026, 12, 18, 1, 0),
        utcOffsetMinutes: 0,
        occupied: {
          day: [const MinuteRange(1380, 1440)],
        },
      );
      expect(slots, [slot('2026-12-18', 0, 60)]);
    });

    test('midnight split with gaps on both days', () {
      final slots = bookTimer(
        startedAt: t(2026, 12, 17, 23, 0),
        stoppedAt: t(2026, 12, 18, 1, 0),
        utcOffsetMinutes: 0,
        occupied: {
          day: [const MinuteRange(1395, 1410)],
          LocalDate(2026, 12, 18): [const MinuteRange(15, 30)],
        },
      );
      expect(slots, [
        slot('2026-12-17', 1380, 15),
        slot('2026-12-17', 1410, 30),
        slot('2026-12-18', 0, 15),
        slot('2026-12-18', 30, 30),
      ]);
    });
  });

  test('invariants hold over a sweep of starts, lengths and offsets', () {
    for (final offset in [-840, -300, 0, 60, 330, 840]) {
      for (var startMinute = 0; startMinute < 24 * 60; startMinute += 7) {
        for (final lengthMinutes in [0, 1, 7, 8, 22, 23, 44, 90, 600, 1500]) {
          final startedAt = t(
            2026,
            3,
            29,
            0,
            0,
          ).add(Duration(minutes: startMinute));
          final slots = bookTimer(
            startedAt: startedAt,
            stoppedAt: startedAt.add(Duration(minutes: lengthMinutes)),
            utcOffsetMinutes: offset,
          );
          final reason = 'offset=$offset start=$startMinute len=$lengthMinutes';
          var total = 0;
          for (final s in slots) {
            expect(
              validateSlot(
                startMinute: s.startMinute,
                durationMinutes: s.durationMinutes,
              ),
              isEmpty,
              reason: reason,
            );
            total += s.durationMinutes;
          }
          // Contiguous, ascending, nothing occupied => full rounded duration is booked.
          final expectedTotal =
              ((lengthMinutes * 60000 + 450000) ~/ 900000).clamp(1, 1 << 20) *
              15;
          expect(total, expectedTotal, reason: reason);
        }
      }
    }
  });
}
