import { Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ApiError, toApiError } from '../core/api/api-error';
import { Api, CreateEntryRequest, TimeEntry, UpdateEntryRequest } from '../core/api/generated';
import {
  createEntry,
  deleteEntry,
  listEntries,
  updateEntry,
} from '../core/api/generated/functions';
import { StintEvent } from '../core/realtime/events';
import { RealtimeService } from '../core/realtime/realtime.service';
import { NOW } from '../core/time/now';
import { findOverlap, entryToRange } from '../shared/grid/grid-math';

export interface DateRange {
  readonly from: string;
  readonly to: string;
}

const TEMP_PREFIX = 'tmp-';
const isTemp = (entry: TimeEntry): boolean => entry.id.startsWith(TEMP_PREFIX);
const byTime = (a: TimeEntry, b: TimeEntry): number =>
  a.date === b.date ? a.startMinute - b.startMinute : a.date < b.date ? -1 : 1;

/**
 * Entries of the currently visible date range. Mutations are optimistic and roll back on
 * failure; realtime events (which also echo our own writes) are merged by id and `updatedAt`.
 */
@Injectable({ providedIn: 'root' })
export class EntriesStore {
  private readonly api = inject(Api);
  private readonly realtime = inject(RealtimeService);
  private readonly now = inject(NOW);

  private readonly _range = signal<DateRange | null>(null);
  private readonly _entries = signal<TimeEntry[]>([]);
  private readonly _loading = signal(false);
  private readonly _error = signal<ApiError | null>(null);
  private loadSeq = 0;
  private tempSeq = 0;

  readonly range = this._range.asReadonly();
  readonly entries = this._entries.asReadonly();
  readonly loading = this._loading.asReadonly();
  readonly error = this._error.asReadonly();
  readonly byDate = computed(() => {
    const map = new Map<string, TimeEntry[]>();
    for (const entry of this._entries()) {
      const list = map.get(entry.date);
      if (list) list.push(entry);
      else map.set(entry.date, [entry]);
    }
    for (const list of map.values()) list.sort(byTime);
    return map;
  });

  constructor() {
    this.realtime.events$.pipe(takeUntilDestroyed()).subscribe((event) => this.onEvent(event));
    this.realtime.resync$.pipe(takeUntilDestroyed()).subscribe(() => void this.reload());
  }

  forDate(date: string): TimeEntry[] {
    return this.byDate().get(date) ?? [];
  }

  /** Makes `range` the visible range and fetches it. Late responses of older calls are dropped. */
  async load(range: DateRange): Promise<void> {
    const current = this._range();
    if (!current || current.from !== range.from || current.to !== range.to) {
      this._entries.set([]);
    }
    this._range.set(range);
    await this.fetch(range);
  }

  reload(): Promise<void> {
    const range = this._range();
    return range ? this.fetch(range) : Promise.resolve();
  }

  async create(input: CreateEntryRequest): Promise<TimeEntry> {
    const times = { startMinute: input.startMinute, durationMinutes: input.durationMinutes };
    const sameDay = this._entries().filter((e) => e.date === input.date);
    if (findOverlap(entryToRange(times), sameDay)) throw overlapError();

    const stamp = new Date(this.now()).toISOString();
    const temp: TimeEntry = {
      id: `${TEMP_PREFIX}${++this.tempSeq}`,
      date: input.date,
      startMinute: input.startMinute,
      durationMinutes: input.durationMinutes,
      projectId: input.projectId,
      note: input.note ?? '',
      source: 'manual',
      createdAt: stamp,
      updatedAt: stamp,
    };
    this._entries.update((list) => [...list, temp]);
    try {
      const created = await this.api.invoke(createEntry, { body: input });
      this._entries.update((list) => list.filter((e) => e.id !== temp.id));
      this.upsert(created);
      return created;
    } catch (error) {
      this._entries.update((list) => list.filter((e) => e.id !== temp.id));
      throw toApiError(error);
    }
  }

  async update(id: string, patch: UpdateEntryRequest): Promise<TimeEntry> {
    const before = this._entries().find((e) => e.id === id);
    if (!before) throw new ApiError('NOT_FOUND', 404, 'Entry not found');
    const next: TimeEntry = { ...before, ...definedOnly(patch) };
    const sameDay = this._entries().filter((e) => e.date === next.date);
    if (findOverlap(entryToRange(next), sameDay, id)) throw overlapError();

    this.replaceLocal(next);
    try {
      const saved = await this.api.invoke(updateEntry, { entryId: id, body: patch });
      this.upsert(saved);
      return saved;
    } catch (error) {
      // Keep a newer version that arrived (event) while our PATCH was in flight.
      if (this._entries().find((e) => e.id === id) === next) this.replaceLocal(before);
      throw toApiError(error);
    }
  }

  /** Deletes an entry; one outside the loaded range (not cached) is still deleted on the server. */
  async remove(id: string): Promise<void> {
    const before = this._entries().find((e) => e.id === id);
    if (before) this.removeLocal(id);
    try {
      await this.api.invoke(deleteEntry, { entryId: id });
    } catch (error) {
      const apiError = toApiError(error);
      if (apiError.hasCode('NOT_FOUND')) return; // already gone elsewhere
      if (before) this.restoreLocal(before);
      throw apiError;
    }
  }

  upsertMany(entries: readonly TimeEntry[]): void {
    for (const entry of entries) this.upsert(entry);
  }

  /** Merges a server-side entry: ignores stale versions and entries outside the visible range. */
  upsert(entry: TimeEntry): void {
    const range = this._range();
    if (range && (entry.date < range.from || entry.date > range.to)) {
      this.removeLocal(entry.id);
      return;
    }
    this._entries.update((list) => {
      const existing = list.find((e) => e.id === entry.id);
      if (existing && Date.parse(existing.updatedAt) > Date.parse(entry.updatedAt)) return list;
      // An event may beat the REST response of our own create: drop the matching placeholder.
      const rest = list.filter(
        (e) =>
          e.id !== entry.id &&
          !(
            isTemp(e) &&
            e.date === entry.date &&
            e.startMinute === entry.startMinute &&
            e.durationMinutes === entry.durationMinutes &&
            e.projectId === entry.projectId
          ),
      );
      return [...rest, entry].sort(byTime);
    });
  }

  reset(): void {
    this.loadSeq++;
    this._range.set(null);
    this._entries.set([]);
    this._error.set(null);
    this._loading.set(false);
  }

  private async fetch(range: DateRange): Promise<void> {
    const seq = ++this.loadSeq;
    this._loading.set(true);
    try {
      const entries = await this.api.invoke(listEntries, { from: range.from, to: range.to });
      if (seq !== this.loadSeq) return;
      // Keep placeholders of creates still in flight.
      const pending = this._entries().filter(isTemp);
      this._entries.set([...entries, ...pending].sort(byTime));
      this._error.set(null);
    } catch (error) {
      if (seq === this.loadSeq) this._error.set(toApiError(error));
    } finally {
      if (seq === this.loadSeq) this._loading.set(false);
    }
  }

  private replaceLocal(entry: TimeEntry): void {
    this._entries.update((list) => list.map((e) => (e.id === entry.id ? entry : e)).sort(byTime));
  }

  private restoreLocal(entry: TimeEntry): void {
    this._entries.update((list) =>
      list.some((e) => e.id === entry.id) ? list : [...list, entry].sort(byTime),
    );
  }

  private removeLocal(id: string): void {
    this._entries.update((list) => list.filter((e) => e.id !== id));
  }

  private onEvent(event: StintEvent): void {
    switch (event.type) {
      case 'entry.created':
      case 'entry.updated':
        this.upsert(event.entry);
        return;
      case 'entry.deleted':
        this.removeLocal(event.id);
        return;
      default:
        return;
    }
  }
}

function overlapError(): ApiError {
  return new ApiError('ENTRY_OVERLAP', 409, 'That time is already booked.');
}

function definedOnly<T extends object>(patch: T): Partial<T> {
  return Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as Partial<T>;
}
