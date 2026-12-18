import { TimeEntry } from '../../core/api/generated';
import { SLOTS_PER_DAY, SlotRange, entryToRange, rangesOverlap } from '../../shared/grid/grid-math';

/** What erasing a range does to the entries under it. */
export interface ErasePlan {
  /** Entries fully inside the erased range. */
  readonly remove: readonly TimeEntry[];
  /** Entries that keep one side: their new range. */
  readonly trim: readonly { readonly entry: TimeEntry; readonly range: SlotRange }[];
  /** Entries cut in the middle: they keep `left`, `right` becomes a new entry. */
  readonly split: readonly {
    readonly entry: TimeEntry;
    readonly left: SlotRange;
    readonly right: SlotRange;
  }[];
}

export function planErase(range: SlotRange, entries: readonly TimeEntry[]): ErasePlan {
  const remove: TimeEntry[] = [];
  const trim: { entry: TimeEntry; range: SlotRange }[] = [];
  const split: { entry: TimeEntry; left: SlotRange; right: SlotRange }[] = [];
  for (const entry of entries) {
    const own = entryToRange(entry);
    if (!rangesOverlap(own, range)) continue;
    const keepLeft = own.start < range.start;
    const keepRight = own.end > range.end;
    const left = { start: own.start, end: range.start };
    const right = { start: range.end, end: own.end };
    if (keepLeft && keepRight) split.push({ entry, left, right });
    else if (keepLeft) trim.push({ entry, range: left });
    else if (keepRight) trim.push({ entry, range: right });
    else remove.push(entry);
  }
  return { remove, trim, split };
}

export const isEmptyPlan = (plan: ErasePlan): boolean =>
  plan.remove.length + plan.trim.length + plan.split.length === 0;

/** Free ranges between the first and the last entry of the day, at least `minSlots` long. */
export function findGaps(entries: readonly TimeEntry[], minSlots = 1): SlotRange[] {
  const ranges = entries.map(entryToRange).sort((a, b) => a.start - b.start);
  const gaps: SlotRange[] = [];
  let reach = ranges[0]?.end ?? 0;
  for (const range of ranges.slice(1)) {
    if (range.start - reach >= minSlots) gaps.push({ start: reach, end: range.start });
    reach = Math.max(reach, range.end);
  }
  return gaps;
}

/** `range` moved to begin at `start` (clamped to the day); `null` when it would cover a booked slot. */
export function moveRange(
  range: SlotRange,
  start: number,
  occupied: readonly boolean[],
): SlotRange | null {
  const length = range.end - range.start;
  const from = Math.min(Math.max(0, start), SLOTS_PER_DAY - length);
  for (let slot = from; slot < from + length; slot++) if (occupied[slot]) return null;
  return { start: from, end: from + length };
}

/**
 * `range` with one edge dragged to `slot`: at least one slot long, inside the day and stopped by the
 * first booked slot on the way.
 */
export function resizeRange(
  range: SlotRange,
  edge: 'start' | 'end',
  slot: number,
  occupied: readonly boolean[],
): SlotRange {
  if (edge === 'end') {
    const target = Math.min(Math.max(slot + 1, range.start + 1), SLOTS_PER_DAY);
    for (let s = range.start; s < target; s++)
      if (occupied[s]) return { start: range.start, end: s };
    return { start: range.start, end: target };
  }
  const target = Math.max(Math.min(slot, range.end - 1), 0);
  for (let s = range.end - 1; s >= target; s--)
    if (occupied[s]) return { start: s + 1, end: range.end };
  return { start: target, end: range.end };
}
