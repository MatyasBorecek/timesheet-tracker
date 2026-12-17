import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ApiError, toApiError } from '../core/api/api-error';
import { Api, WeekSummary } from '../core/api/generated';
import { getWeekSummary } from '../core/api/generated/functions';
import { StintEvent } from '../core/realtime/events';
import { RealtimeService } from '../core/realtime/realtime.service';
import { addDays } from '../shared/dates';

export const WEEK_REFRESH_DEBOUNCE_MS = 300;

/** Summary of the week on screen. Realtime changes inside that week trigger a debounced refetch. */
@Injectable({ providedIn: 'root' })
export class WeekStore {
  private readonly api = inject(Api);
  private readonly realtime = inject(RealtimeService);

  private readonly _weekStart = signal<string | null>(null);
  private readonly _summary = signal<WeekSummary | null>(null);
  private readonly _loading = signal(false);
  private readonly _error = signal<ApiError | null>(null);
  private seq = 0;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;

  readonly weekStart = this._weekStart.asReadonly();
  readonly summary = this._summary.asReadonly();
  readonly loading = this._loading.asReadonly();
  readonly error = this._error.asReadonly();

  constructor() {
    this.realtime.events$.pipe(takeUntilDestroyed()).subscribe((event) => this.onEvent(event));
    this.realtime.resync$.pipe(takeUntilDestroyed()).subscribe(() => this.scheduleRefresh());
    inject(DestroyRef).onDestroy(() => this.clearTimer());
  }

  async load(weekStart: string): Promise<void> {
    if (this._weekStart() !== weekStart) this._summary.set(null);
    this._weekStart.set(weekStart);
    await this.fetch(weekStart);
  }

  reset(): void {
    this.seq++;
    this.clearTimer();
    this._weekStart.set(null);
    this._summary.set(null);
    this._error.set(null);
    this._loading.set(false);
  }

  private async fetch(weekStart: string): Promise<void> {
    const seq = ++this.seq;
    this._loading.set(true);
    try {
      const summary = await this.api.invoke(getWeekSummary, { weekStart });
      if (seq !== this.seq) return;
      this._summary.set(summary);
      this._error.set(null);
    } catch (error) {
      if (seq === this.seq) this._error.set(toApiError(error));
    } finally {
      if (seq === this.seq) this._loading.set(false);
    }
  }

  private onEvent(event: StintEvent): void {
    const weekStart = this._weekStart();
    if (!weekStart) return;
    switch (event.type) {
      case 'entry.created':
        if (this.inWeek(event.entry.date, weekStart)) this.scheduleRefresh();
        return;
      case 'entry.updated':
        this.scheduleRefresh(); // the entry may have moved out of this week: old date unknown
        return;
      case 'entry.deleted':
        this.scheduleRefresh(); // only the id is known
        return;
      case 'timer.updated':
        // A stop books entries; the entry events follow, but the idle edge is a cheap safety net.
        if (!event.timer.running) this.scheduleRefresh();
        return;
      case 'project.upserted':
      case 'project.deleted':
        return;
    }
  }

  private inWeek(date: string, weekStart: string): boolean {
    return date >= weekStart && date <= addDays(weekStart, 6);
  }

  private scheduleRefresh(): void {
    const weekStart = this._weekStart();
    if (!weekStart) return;
    this.clearTimer();
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = null;
      void this.fetch(weekStart);
    }, WEEK_REFRESH_DEBOUNCE_MS);
  }

  private clearTimer(): void {
    if (this.refreshTimer !== null) clearTimeout(this.refreshTimer);
    this.refreshTimer = null;
  }
}
