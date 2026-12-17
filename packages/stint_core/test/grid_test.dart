import 'package:stint_core/stint_core.dart';
import 'package:test/test.dart';

void main() {
  test('constants', () {
    expect(slotMinutes, 15);
    expect(minutesPerDay, 1440);
    expect(slotsPerDay, 96);
    expect(maxStartMinute, 1425);
  });

  group('validateSlot', () {
    // start, duration, expected "field: message" list
    final cases = <(int, int, List<String>)>[
      (0, 15, []),
      (0, 1440, []),
      (1425, 15, []),
      (540, 480, []),
      (1380, 60, []),
      (7, 15, ['startMinute: must be a multiple of 15']),
      (-15, 15, ['startMinute: must be between 0 and 1425']),
      (1440, 15, ['startMinute: must be between 0 and 1425']),
      (1430, 15, ['startMinute: must be between 0 and 1425']),
      (0, 20, ['durationMinutes: must be a multiple of 15']),
      (0, 10, ['durationMinutes: must be between 15 and 1440']),
      (0, 0, ['durationMinutes: must be between 15 and 1440']),
      (0, -15, ['durationMinutes: must be between 15 and 1440']),
      (0, 1455, ['durationMinutes: must be between 15 and 1440']),
      (
        1425,
        30,
        ['durationMinutes: startMinute + durationMinutes must not exceed 1440'],
      ),
      (
        60,
        1440,
        ['durationMinutes: startMinute + durationMinutes must not exceed 1440'],
      ),
      (
        1,
        1,
        [
          'startMinute: must be a multiple of 15',
          'durationMinutes: must be between 15 and 1440',
        ],
      ),
    ];
    for (final (start, duration, expected) in cases) {
      test('start=$start duration=$duration', () {
        final errors = validateSlot(
          startMinute: start,
          durationMinutes: duration,
        );
        expect(errors.map((e) => e.toString()).toList(), expected);
      });
    }

    test('every on-grid slot that fits in a day is valid (exhaustive)', () {
      for (var start = 0; start <= 1425; start += 15) {
        for (var duration = 15; start + duration <= 1440; duration += 15) {
          expect(
            validateSlot(startMinute: start, durationMinutes: duration),
            isEmpty,
            reason: '$start+$duration',
          );
        }
      }
    });
  });

  group('slotsOverlap', () {
    final cases = <(int, int, int, int, bool)>[
      (0, 60, 60, 60, false), // touching
      (60, 60, 0, 60, false),
      (0, 60, 45, 60, true),
      (45, 60, 0, 60, true),
      (0, 120, 30, 15, true), // containment
      (30, 15, 0, 120, true),
      (0, 15, 0, 15, true), // identical
      (0, 15, 1425, 15, false),
      (600, 30, 900, 30, false),
    ];
    for (final (a, da, b, db, expected) in cases) {
      test('$a+$da vs $b+$db => $expected', () {
        expect(slotsOverlap(a, da, b, db), expected);
        expect(slotsOverlap(b, db, a, da), expected, reason: 'symmetric');
      });
    }
  });

  group('subtractRanges', () {
    const span = MinuteRange(600, 720);
    final cases = <(String, List<MinuteRange>, List<MinuteRange>)>[
      ('nothing occupied', [], [span]),
      (
        'unrelated',
        [const MinuteRange(0, 600), const MinuteRange(720, 800)],
        [span],
      ),
      ('covers all', [const MinuteRange(0, 1440)], []),
      ('exact', [const MinuteRange(600, 720)], []),
      ('head', [const MinuteRange(500, 630)], [const MinuteRange(630, 720)]),
      ('tail', [const MinuteRange(690, 800)], [const MinuteRange(600, 690)]),
      (
        'middle',
        [const MinuteRange(630, 660)],
        [const MinuteRange(600, 630), const MinuteRange(660, 720)],
      ),
      (
        'two blocks, unsorted',
        [const MinuteRange(690, 705), const MinuteRange(615, 630)],
        [
          const MinuteRange(600, 615),
          const MinuteRange(630, 690),
          const MinuteRange(705, 720),
        ],
      ),
      (
        'overlapping blocks',
        [const MinuteRange(610, 650), const MinuteRange(640, 700)],
        [const MinuteRange(600, 610), const MinuteRange(700, 720)],
      ),
      (
        'touching blocks leave no gap',
        [const MinuteRange(600, 660), const MinuteRange(660, 720)],
        [],
      ),
    ];
    for (final (name, occupied, expected) in cases) {
      test(name, () => expect(subtractRanges(span, occupied), expected));
    }
  });

  test('floorToSlot', () {
    expect(floorToSlot(0), 0);
    expect(floorToSlot(14), 0);
    expect(floorToSlot(15), 15);
    expect(floorToSlot(1439), 1425);
  });

  test('formatMinuteOfDay', () {
    expect(formatMinuteOfDay(0), '00:00');
    expect(formatMinuteOfDay(545), '09:05');
    expect(formatMinuteOfDay(1425), '23:45');
    expect(formatMinuteOfDay(1440), '24:00');
  });

  test('MinuteRange basics', () {
    const r = MinuteRange.ofDuration(60, 30);
    expect(r, const MinuteRange(60, 90));
    expect(r.length, 30);
    expect(r.isEmpty, isFalse);
    expect(const MinuteRange(10, 10).isEmpty, isTrue);
  });
}
