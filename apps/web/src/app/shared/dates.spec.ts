import {
  addDays,
  dayOfMonth,
  daysBetween,
  formatClock,
  formatDuration,
  formatMinutes,
  isIsoDate,
  isMonday,
  isoWeekNumber,
  minuteToTime,
  mondayOf,
  monthRange,
  parseIsoDate,
  timeToMinute,
  toIsoDate,
  todayIso,
  weekdayName,
} from './dates';

describe('parseIsoDate / isIsoDate', () => {
  it('parses a valid ISO date as local midnight', () => {
    const date = parseIsoDate('2025-03-07');
    expect(date).not.toBeNull();
    expect(date?.getFullYear()).toBe(2025);
    expect(date?.getMonth()).toBe(2);
    expect(date?.getDate()).toBe(7);
    expect(date?.getHours()).toBe(0);
    expect(isIsoDate('2025-03-07')).toBe(true);
  });

  it('accepts Feb 29 in a leap year', () => {
    expect(isIsoDate('2024-02-29')).toBe(true);
  });

  it.each([
    ['non-existent day', '2025-02-30'],
    ['Feb 29 in a non-leap year', '2025-02-29'],
    ['month 13', '2025-13-01'],
    ['month 00', '2025-00-10'],
    ['day 00', '2025-01-00'],
    ['day 32', '2025-01-32'],
    ['single-digit month', '2025-1-05'],
    ['trailing time', '2025-01-05T00:00'],
    ['leading space', ' 2025-01-05'],
    ['slashes', '2025/01/05'],
    ['empty', ''],
    ['null', null],
    ['undefined', undefined],
  ])('rejects %s', (_label, value) => {
    expect(parseIsoDate(value)).toBeNull();
    expect(isIsoDate(value)).toBe(false);
  });
});

describe('toIsoDate / todayIso', () => {
  it('zero-pads month and day', () => {
    expect(toIsoDate(new Date(2025, 0, 5))).toBe('2025-01-05');
  });

  it('formats "today" from epoch ms in local time', () => {
    const ms = new Date(2025, 11, 31, 23, 59).getTime();
    expect(todayIso(ms)).toBe('2025-12-31');
  });
});

describe('addDays', () => {
  it.each([
    ['2025-01-31', 1, '2025-02-01'],
    ['2025-02-28', 1, '2025-03-01'],
    ['2024-02-28', 1, '2024-02-29'],
    ['2025-12-31', 1, '2026-01-01'],
    ['2026-01-01', -1, '2025-12-31'],
    ['2025-03-01', -1, '2025-02-28'],
    ['2025-01-15', 0, '2025-01-15'],
    ['2025-01-15', 30, '2025-02-14'],
    // EU DST: 2025-03-30 (spring forward), 2025-10-26 (fall back)
    ['2025-03-29', 1, '2025-03-30'],
    ['2025-03-30', 1, '2025-03-31'],
    ['2025-03-28', 7, '2025-04-04'],
    ['2025-10-25', 1, '2025-10-26'],
    ['2025-10-26', 1, '2025-10-27'],
    ['2025-10-27', -7, '2025-10-20'],
    // US DST: 2025-03-09, 2025-11-02
    ['2025-03-08', 2, '2025-03-10'],
    ['2025-11-01', 2, '2025-11-03'],
  ])('%s + %i days -> %s', (from, days, expected) => {
    expect(addDays(from, days)).toBe(expected);
  });

  it('throws on an invalid date', () => {
    expect(() => addDays('2025-02-30', 1)).toThrow(/Invalid ISO date/);
  });
});

describe('daysBetween', () => {
  it.each([
    ['2025-01-01', '2025-01-01', 0],
    ['2025-01-01', '2025-01-08', 7],
    ['2025-01-08', '2025-01-01', -7],
    ['2025-03-29', '2025-03-31', 2], // across EU spring-forward
    ['2025-10-25', '2025-10-27', 2], // across EU fall-back
    ['2024-01-01', '2025-01-01', 366],
  ])('%s -> %s = %i', (from, to, expected) => {
    expect(daysBetween(from, to)).toBe(expected);
  });

  it('throws on an invalid date', () => {
    expect(() => daysBetween('2025-01-01', 'nope')).toThrow(/Invalid ISO date/);
  });
});

describe('mondayOf / isMonday', () => {
  it.each([
    ['2025-03-24', '2025-03-24'], // Monday itself
    ['2025-03-26', '2025-03-24'], // Wednesday
    ['2025-03-30', '2025-03-24'], // Sunday (also DST day)
    ['2025-01-01', '2024-12-30'], // across year boundary
    ['2025-03-02', '2025-02-24'], // across month boundary
  ])('mondayOf(%s) = %s', (iso, expected) => {
    expect(mondayOf(iso)).toBe(expected);
    expect(isMonday(expected)).toBe(true);
  });

  it('isMonday is false for other days and invalid input', () => {
    expect(isMonday('2025-03-30')).toBe(false);
    expect(isMonday('garbage')).toBe(false);
  });

  it('mondayOf throws on an invalid date', () => {
    expect(() => mondayOf('2025-13-01')).toThrow(/Invalid ISO date/);
  });
});

describe('monthRange', () => {
  it.each([
    ['2025-01-15', '2025-01-01', '2025-01-31'],
    ['2025-02-01', '2025-02-01', '2025-02-28'],
    ['2024-02-10', '2024-02-01', '2024-02-29'],
    ['2025-04-30', '2025-04-01', '2025-04-30'],
    ['2025-12-31', '2025-12-01', '2025-12-31'],
  ])('monthRange(%s) = %s..%s', (iso, from, to) => {
    expect(monthRange(iso)).toEqual({ from, to });
  });

  it('throws on an invalid date', () => {
    expect(() => monthRange('x')).toThrow(/Invalid ISO date/);
  });
});

describe('formatMinutes', () => {
  it.each([
    [0, '0:00'],
    [5, '0:05'],
    [60, '1:00'],
    [75, '1:15'],
    [600, '10:00'],
    [1440, '24:00'],
    [2400, '40:00'],
    [59.6, '1:00'],
    [-15, '0:00'],
  ])('%d -> %s', (minutes, expected) => {
    expect(formatMinutes(minutes)).toBe(expected);
  });
});

describe('formatClock', () => {
  it.each([
    [0, '00:00:00'],
    [59.9, '00:00:59'],
    [3725, '01:02:05'],
    [-1, '00:00:00'],
    [36_000, '10:00:00'],
  ])('%d s -> %s', (seconds, expected) => {
    expect(formatClock(seconds)).toBe(expected);
  });
});

describe('minuteToTime', () => {
  it.each([
    [0, '00:00'],
    [15, '00:15'],
    [570, '09:30'],
    [1425, '23:45'],
    [1440, '24:00'],
  ])('%i -> %s', (minute, expected) => {
    expect(minuteToTime(minute)).toBe(expected);
  });
});

describe('timeToMinute', () => {
  it.each([
    ['00:00', 0],
    ['7:05', 425],
    ['09:30', 570],
    ['23:45', 1425],
    ['24:00', 1440],
    [' 08:30 ', 510],
  ])('%s -> %i', (value, expected) => {
    expect(timeToMinute(value)).toBe(expected);
  });

  it.each(['24:15', '25:00', '12:60', '12:5', '123:00', '12.30', '', 'abc', '-1:00'])(
    'rejects %s',
    (value) => {
      expect(timeToMinute(value)).toBeNull();
    },
  );

  it('round-trips with minuteToTime across the grid', () => {
    for (let m = 0; m <= 1440; m += 15) {
      expect(timeToMinute(minuteToTime(m))).toBe(m);
    }
  });
});

describe('formatDuration', () => {
  it.each([
    [0, '0 min'],
    [15, '15 min'],
    [45, '45 min'],
    [60, '1 h'],
    [75, '1 h 15'],
    [125, '2 h 05'],
    [480, '8 h'],
    [-5, '0 min'],
  ])('%i -> %s', (minutes, expected) => {
    expect(formatDuration(minutes)).toBe(expected);
  });
});

describe('isoWeekNumber', () => {
  it.each([
    ['2025-12-18', 51],
    ['2025-12-29', 1],
    ['2026-01-01', 1],
    ['2021-01-03', 53],
    ['2021-01-04', 1],
    ['2024-06-15', 24],
  ])('%s -> week %i', (iso, expected) => {
    expect(isoWeekNumber(iso)).toBe(expected);
  });
});

describe('weekdayName / dayOfMonth', () => {
  it('names the weekday in English', () => {
    expect(weekdayName('2025-12-18')).toBe('Thursday');
    expect(weekdayName('2025-12-18', 'short')).toBe('Thu');
  });

  it('returns the day of month', () => {
    expect(dayOfMonth('2025-12-08')).toBe(8);
    expect(dayOfMonth('nope')).toBe(0);
  });
});
