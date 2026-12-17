/** Pure maths of the day grid: 96 slots of 15 minutes. Slot ranges are `[start, end)`. */

export const SLOT_MINUTES = 15;
export const SLOTS_PER_DAY = 96;
export const MINUTES_PER_DAY = SLOTS_PER_DAY * SLOT_MINUTES;

export interface SlotRange {
  /** First slot (inclusive), 0..95. */
  readonly start: number;
  /** Slot after the last one (exclusive), 1..96. */
  readonly end: number;
}

export interface GridEntry {
  readonly id: string;
  readonly startMinute: number;
  readonly durationMinutes: number;
}

export interface EntryTimes {
  readonly startMinute: number;
  readonly durationMinutes: number;
}

export const slotToMinute = (slot: number): number => slot * SLOT_MINUTES;

export const minuteToSlot = (minute: number): number => Math.floor(minute / SLOT_MINUTES);

export const clampSlot = (slot: number): number =>
  Math.min(SLOTS_PER_DAY - 1, Math.max(0, Math.trunc(slot)));

/** Maps a vertical pointer offset inside the grid to a slot (clamped to the grid). */
export function slotFromOffset(offsetY: number, gridHeight: number): number {
  if (gridHeight <= 0) return 0;
  return clampSlot(Math.floor((offsetY / gridHeight) * SLOTS_PER_DAY));
}

export function entryToRange(entry: EntryTimes): SlotRange {
  return {
    start: minuteToSlot(entry.startMinute),
    end: minuteToSlot(entry.startMinute + entry.durationMinutes),
  };
}

export function rangeToTimes(range: SlotRange): EntryTimes {
  return {
    startMinute: slotToMinute(range.start),
    durationMinutes: slotToMinute(range.end - range.start),
  };
}

/** Range covering both slots, whichever is first. */
export function rangeBetween(a: number, b: number): SlotRange {
  return { start: Math.min(a, b), end: Math.max(a, b) + 1 };
}

export const rangesOverlap = (a: SlotRange, b: SlotRange): boolean =>
  a.start < b.end && b.start < a.end;

/** First entry overlapping `range` (ignoring `excludeId`), if any. */
export function findOverlap<T extends GridEntry>(
  range: SlotRange,
  entries: readonly T[],
  excludeId?: string,
): T | undefined {
  return entries.find((e) => e.id !== excludeId && rangesOverlap(range, entryToRange(e)));
}

/** Per-slot occupancy of a day. */
export function occupiedSlots(entries: readonly GridEntry[], excludeId?: string): boolean[] {
  const occupied = new Array<boolean>(SLOTS_PER_DAY).fill(false);
  for (const entry of entries) {
    if (entry.id === excludeId) continue;
    const { start, end } = entryToRange(entry);
    for (let slot = start; slot < end && slot < SLOTS_PER_DAY; slot++) occupied[slot] = true;
  }
  return occupied;
}

/**
 * The range painted by dragging from `anchor` to `current`. Painting never crosses an occupied
 * slot: it stops right before the first one in the drag direction. `null` when the anchor
 * itself is occupied.
 */
export function clampPaintRange(
  anchor: number,
  current: number,
  occupied: readonly boolean[],
): SlotRange | null {
  if (occupied[anchor]) return null;
  const step = current >= anchor ? 1 : -1;
  let reach = anchor;
  while (reach !== current) {
    const next = reach + step;
    if (next < 0 || next >= SLOTS_PER_DAY || occupied[next]) break;
    reach = next;
  }
  return rangeBetween(anchor, reach);
}

/** CSS percentages for positioning a range inside the 24 h column. */
export function rangeLayout(range: SlotRange): { topPct: number; heightPct: number } {
  return {
    topPct: (range.start / SLOTS_PER_DAY) * 100,
    heightPct: ((range.end - range.start) / SLOTS_PER_DAY) * 100,
  };
}
