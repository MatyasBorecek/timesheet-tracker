import {
  GridEntry,
  MINUTES_PER_DAY,
  SLOTS_PER_DAY,
  SlotRange,
  clampPaintRange,
  clampSlot,
  entryToRange,
  findOverlap,
  minuteToSlot,
  occupiedSlots,
  rangeBetween,
  rangeLayout,
  rangeToTimes,
  rangesOverlap,
  slotFromOffset,
  slotToMinute,
} from './grid-math';

const entry = (id: string, startMinute: number, durationMinutes: number): GridEntry => ({
  id,
  startMinute,
  durationMinutes,
});

describe('grid constants', () => {
  it('has 96 slots covering 1440 minutes', () => {
    expect(SLOTS_PER_DAY).toBe(96);
    expect(MINUTES_PER_DAY).toBe(1440);
  });
});

describe('slot <-> minute', () => {
  it.each([
    [0, 0],
    [1, 15],
    [32, 480],
    [95, 1425],
    [96, 1440],
  ])('slotToMinute(%i) = %i', (slot, minute) => {
    expect(slotToMinute(slot)).toBe(minute);
  });

  it.each([
    [0, 0],
    [14, 0],
    [15, 1],
    [1425, 95],
    [1439, 95],
    [1440, 96],
  ])('minuteToSlot(%i) = %i', (minute, slot) => {
    expect(minuteToSlot(minute)).toBe(slot);
  });

  it.each([
    [-5, 0],
    [0, 0],
    [3.9, 3],
    [95, 95],
    [96, 95],
    [500, 95],
  ])('clampSlot(%f) = %i', (slot, expected) => {
    expect(clampSlot(slot)).toBe(expected);
  });
});

describe('slotFromOffset', () => {
  const height = 960; // 10 px per slot

  it.each([
    [0, 0],
    [9.9, 0],
    [10, 1],
    [479, 47],
    [950, 95],
    [959.9, 95],
  ])('offset %f -> slot %i', (offset, slot) => {
    expect(slotFromOffset(offset, height)).toBe(slot);
  });

  it('clamps offsets outside the grid', () => {
    expect(slotFromOffset(-40, height)).toBe(0);
    expect(slotFromOffset(height, height)).toBe(95);
    expect(slotFromOffset(height * 3, height)).toBe(95);
  });

  it('returns 0 for a degenerate grid height', () => {
    expect(slotFromOffset(100, 0)).toBe(0);
    expect(slotFromOffset(100, -5)).toBe(0);
  });
});

describe('entryToRange / rangeToTimes', () => {
  it.each([
    [
      { startMinute: 0, durationMinutes: 15 },
      { start: 0, end: 1 },
    ],
    [
      { startMinute: 540, durationMinutes: 60 },
      { start: 36, end: 40 },
    ],
    [
      { startMinute: 1425, durationMinutes: 15 },
      { start: 95, end: 96 },
    ],
    [
      { startMinute: 0, durationMinutes: 1440 },
      { start: 0, end: 96 },
    ],
  ])('maps %j to %j', (times, range) => {
    expect(entryToRange(times)).toEqual(range);
  });

  it.each([
    { startMinute: 0, durationMinutes: 15 },
    { startMinute: 480, durationMinutes: 90 },
    { startMinute: 1425, durationMinutes: 15 },
    { startMinute: 0, durationMinutes: 1440 },
  ])('round trips %j', (times) => {
    expect(rangeToTimes(entryToRange(times))).toEqual(times);
  });

  it('rangeToTimes converts slots to minutes', () => {
    expect(rangeToTimes({ start: 4, end: 8 })).toEqual({ startMinute: 60, durationMinutes: 60 });
  });
});

describe('rangeBetween', () => {
  it('is inclusive of both slots regardless of order', () => {
    expect(rangeBetween(3, 6)).toEqual({ start: 3, end: 7 });
    expect(rangeBetween(6, 3)).toEqual({ start: 3, end: 7 });
  });

  it('covers a single slot when both are equal', () => {
    expect(rangeBetween(5, 5)).toEqual({ start: 5, end: 6 });
  });
});

describe('rangesOverlap', () => {
  const base: SlotRange = { start: 10, end: 20 };

  it.each<[string, SlotRange, boolean]>([
    ['intersecting at the start', { start: 5, end: 11 }, true],
    ['intersecting at the end', { start: 19, end: 25 }, true],
    ['contained', { start: 12, end: 14 }, true],
    ['containing', { start: 0, end: 96 }, true],
    ['identical', { start: 10, end: 20 }, true],
    ['touching before (end === start)', { start: 0, end: 10 }, false],
    ['touching after (start === end)', { start: 20, end: 30 }, false],
    ['disjoint before', { start: 0, end: 5 }, false],
    ['disjoint after', { start: 50, end: 60 }, false],
  ])('%s -> %s', (_name, other, expected) => {
    expect(rangesOverlap(base, other)).toBe(expected);
    expect(rangesOverlap(other, base)).toBe(expected);
  });
});

describe('findOverlap', () => {
  const entries = [entry('a', 60, 60), entry('b', 180, 30)]; // slots 4..8 and 12..14

  it('returns the first overlapping entry', () => {
    expect(findOverlap({ start: 7, end: 13 }, entries)?.id).toBe('a');
  });

  it('returns undefined when the range only touches entries', () => {
    expect(findOverlap({ start: 8, end: 12 }, entries)).toBeUndefined();
    expect(findOverlap({ start: 0, end: 4 }, entries)).toBeUndefined();
  });

  it('ignores the excluded entry', () => {
    expect(findOverlap({ start: 4, end: 8 }, entries, 'a')).toBeUndefined();
    expect(findOverlap({ start: 4, end: 14 }, entries, 'a')?.id).toBe('b');
  });

  it('handles an empty list', () => {
    expect(findOverlap({ start: 0, end: 96 }, [])).toBeUndefined();
  });
});

describe('occupiedSlots', () => {
  it('is all free for no entries', () => {
    const occupied = occupiedSlots([]);
    expect(occupied).toHaveLength(SLOTS_PER_DAY);
    expect(occupied.every((o) => !o)).toBe(true);
  });

  it('marks exactly the booked slots', () => {
    const occupied = occupiedSlots([entry('a', 0, 30), entry('b', 1425, 15)]);
    const indices = occupied.flatMap((o, i) => (o ? [i] : []));
    expect(indices).toEqual([0, 1, 95]);
  });

  it('does not overflow past the last slot', () => {
    const occupied = occupiedSlots([entry('a', 1400, 200)]);
    expect(occupied).toHaveLength(SLOTS_PER_DAY);
    expect(occupied[93]).toBe(true);
    expect(occupied[95]).toBe(true);
  });

  it('skips the excluded entry', () => {
    const occupied = occupiedSlots([entry('a', 0, 15), entry('b', 15, 15)], 'a');
    expect(occupied[0]).toBe(false);
    expect(occupied[1]).toBe(true);
  });
});

describe('clampPaintRange', () => {
  const free = (): boolean[] => new Array<boolean>(SLOTS_PER_DAY).fill(false);
  const withOccupied = (...slots: number[]): boolean[] => {
    const occupied = free();
    for (const slot of slots) occupied[slot] = true;
    return occupied;
  };

  it('returns a single slot when anchor equals current', () => {
    expect(clampPaintRange(10, 10, free())).toEqual({ start: 10, end: 11 });
  });

  it('paints downward and upward over free slots', () => {
    expect(clampPaintRange(10, 14, free())).toEqual({ start: 10, end: 15 });
    expect(clampPaintRange(14, 10, free())).toEqual({ start: 10, end: 15 });
  });

  it('stops right before an occupied slot when dragging down', () => {
    expect(clampPaintRange(10, 20, withOccupied(15))).toEqual({ start: 10, end: 15 });
  });

  it('stops right before an occupied slot when dragging up', () => {
    expect(clampPaintRange(20, 10, withOccupied(15))).toEqual({ start: 16, end: 21 });
  });

  it('does not jump over an occupied slot to free ones beyond it', () => {
    const range = clampPaintRange(10, 30, withOccupied(12, 13, 14));
    expect(range).toEqual({ start: 10, end: 12 });
  });

  it('returns null when the anchor is occupied', () => {
    expect(clampPaintRange(15, 20, withOccupied(15))).toBeNull();
    expect(clampPaintRange(15, 10, withOccupied(15))).toBeNull();
  });

  it('collapses to the anchor when the neighbour is occupied', () => {
    expect(clampPaintRange(10, 20, withOccupied(11))).toEqual({ start: 10, end: 11 });
    expect(clampPaintRange(10, 0, withOccupied(9))).toEqual({ start: 10, end: 11 });
  });

  it('reaches the grid edges', () => {
    expect(clampPaintRange(0, 95, free())).toEqual({ start: 0, end: 96 });
    expect(clampPaintRange(95, 0, free())).toEqual({ start: 0, end: 96 });
  });

  it('never leaves the grid when current is out of bounds', () => {
    expect(clampPaintRange(94, 200, free())).toEqual({ start: 94, end: 96 });
    expect(clampPaintRange(1, -20, free())).toEqual({ start: 0, end: 2 });
  });
});

describe('rangeLayout', () => {
  it('converts slots to percentages of the column', () => {
    expect(rangeLayout({ start: 0, end: 96 })).toEqual({ topPct: 0, heightPct: 100 });
    expect(rangeLayout({ start: 48, end: 72 })).toEqual({ topPct: 50, heightPct: 25 });
  });
});
