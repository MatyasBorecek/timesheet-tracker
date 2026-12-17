import { computed, signal } from '@angular/core';
import { SlotRange, clampPaintRange, clampSlot } from './grid-math';

/**
 * State machine for painting a time range, shared by pointer drag and keyboard input:
 * `begin` → `move`* → `end` (commit) or `cancel`.
 */
export class PaintController {
  private readonly anchor = signal<number | null>(null);
  private readonly head = signal<number | null>(null);

  /** @param occupied reads the current per-slot occupancy (re-evaluated on every change). */
  constructor(private readonly occupied: () => readonly boolean[]) {}

  readonly active = computed(() => this.anchor() !== null);

  /** The range that would be committed now (never overlaps an existing entry). */
  readonly preview = computed<SlotRange | null>(() => {
    const anchor = this.anchor();
    const head = this.head();
    return anchor === null || head === null ? null : clampPaintRange(anchor, head, this.occupied());
  });

  /** Starts at `slot`; refuses (returns false) when the slot is already booked. */
  begin(slot: number): boolean {
    const start = clampSlot(slot);
    if (this.occupied()[start]) return false;
    this.anchor.set(start);
    this.head.set(start);
    return true;
  }

  move(slot: number): void {
    if (this.anchor() !== null) this.head.set(clampSlot(slot));
  }

  /** Finishes painting and returns the range to book (or `null`). */
  end(): SlotRange | null {
    const range = this.preview();
    this.cancel();
    return range;
  }

  cancel(): void {
    this.anchor.set(null);
    this.head.set(null);
  }
}
