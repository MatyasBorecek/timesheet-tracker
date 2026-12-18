import { TimeEntry } from '../../core/api/generated';
import { SLOTS_PER_DAY, occupiedSlots } from '../../shared/grid/grid-math';
import { findGaps, isEmptyPlan, moveRange, planErase, resizeRange } from './day-ops';

const entry = (id: string, startMinute: number, durationMinutes: number): TimeEntry => ({
  id,
  projectId: 'p1',
  date: '2026-05-13',
  startMinute,
  durationMinutes,
  note: '',
  source: 'manual',
  createdAt: '2026-05-13T08:00:00Z',
  updatedAt: '2026-05-13T08:00:00Z',
});

describe('day-ops', () => {
  describe('planErase', () => {
    it('removes entries fully inside the range', () => {
      const a = entry('a', 480, 30); // slots 32-34
      const plan = planErase({ start: 32, end: 34 }, [a]);
      expect(plan.remove).toEqual([a]);
      expect(plan.trim).toEqual([]);
      expect(plan.split).toEqual([]);
    });

    it('trims entries that stick out on one side', () => {
      const a = entry('a', 450, 45); // slots 30-33
      const b = entry('b', 525, 45); // slots 35-38
      const plan = planErase({ start: 32, end: 36 }, [a, b]);
      expect(plan.trim).toEqual([
        { entry: a, range: { start: 30, end: 32 } },
        { entry: b, range: { start: 36, end: 38 } },
      ]);
      expect(plan.remove).toEqual([]);
    });

    it('splits an entry erased in the middle', () => {
      const a = entry('a', 480, 120); // slots 32-40
      const plan = planErase({ start: 34, end: 36 }, [a]);
      expect(plan.split).toEqual([
        { entry: a, left: { start: 32, end: 34 }, right: { start: 36, end: 40 } },
      ]);
    });

    it('is empty when nothing is under the range', () => {
      const plan = planErase({ start: 10, end: 12 }, [entry('a', 480, 30)]);
      expect(isEmptyPlan(plan)).toBe(true);
    });
  });

  describe('findGaps', () => {
    it('returns free ranges between booked entries, in order', () => {
      const gaps = findGaps([entry('c', 720, 60), entry('a', 480, 60), entry('b', 570, 30)]);
      expect(gaps).toEqual([
        { start: 36, end: 38 },
        { start: 40, end: 48 },
      ]);
    });

    it('ignores gaps shorter than the minimum and overlapping reach', () => {
      const gaps = findGaps([entry('a', 480, 120), entry('b', 510, 15), entry('c', 615, 15)], 2);
      expect(gaps).toEqual([]);
    });

    it('has no gaps for zero or one entry', () => {
      expect(findGaps([])).toEqual([]);
      expect(findGaps([entry('a', 480, 30)])).toEqual([]);
    });
  });

  describe('moveRange', () => {
    const occupied = occupiedSlots([entry('x', 600, 30)]); // slots 40-42

    it('moves a range to a free start', () => {
      expect(moveRange({ start: 32, end: 34 }, 36, occupied)).toEqual({ start: 36, end: 38 });
    });

    it('clamps to the day', () => {
      expect(moveRange({ start: 32, end: 36 }, -5, occupied)).toEqual({ start: 0, end: 4 });
      expect(moveRange({ start: 32, end: 36 }, 95, occupied)).toEqual({
        start: SLOTS_PER_DAY - 4,
        end: SLOTS_PER_DAY,
      });
    });

    it('returns null when the target covers a booked slot', () => {
      expect(moveRange({ start: 32, end: 34 }, 39, occupied)).toBeNull();
    });
  });

  describe('resizeRange', () => {
    const occupied = occupiedSlots([entry('x', 600, 30), entry('y', 300, 30)]); // 40-42, 20-22

    it('drags the end edge, keeping at least one slot', () => {
      expect(resizeRange({ start: 32, end: 34 }, 'end', 35, occupied)).toEqual({
        start: 32,
        end: 36,
      });
      expect(resizeRange({ start: 32, end: 34 }, 'end', 10, occupied)).toEqual({
        start: 32,
        end: 33,
      });
    });

    it('stops the end edge at the first booked slot', () => {
      expect(resizeRange({ start: 32, end: 34 }, 'end', 45, occupied)).toEqual({
        start: 32,
        end: 40,
      });
    });

    it('drags the start edge and stops at a booked slot', () => {
      expect(resizeRange({ start: 32, end: 34 }, 'start', 30, occupied)).toEqual({
        start: 30,
        end: 34,
      });
      expect(resizeRange({ start: 32, end: 34 }, 'start', 0, occupied)).toEqual({
        start: 22,
        end: 34,
      });
      expect(resizeRange({ start: 32, end: 34 }, 'start', 40, occupied)).toEqual({
        start: 33,
        end: 34,
      });
    });
  });
});
