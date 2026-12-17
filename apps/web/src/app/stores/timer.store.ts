import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ApiError, toApiError } from '../core/api/api-error';
import { Api, StopTimerResponse, TimerState, UpdateTimerRequest } from '../core/api/generated';
import {
  discardTimer,
  getTimer,
  startTimer,
  stopTimer,
  updateTimer,
} from '../core/api/generated/functions';
import { RealtimeService } from '../core/realtime/realtime.service';
import { NOW } from '../core/time/now';
import { EntriesStore } from './entries.store';

const IDLE: TimerState = { running: false };
const TICK_MS = 1000;

/**
 * The single running timer. The elapsed time ticks locally from `startedAt`, corrected by the
 * offset between the server clock (`serverTime` / event `sentAt`) and this device's clock.
 */
@Injectable({ providedIn: 'root' })
export class TimerStore {
  private readonly api = inject(Api);
  private readonly realtime = inject(RealtimeService);
  private readonly entries = inject(EntriesStore);
  private readonly now = inject(NOW);

  private readonly _state = signal<TimerState>(IDLE);
  private readonly _tick = signal(this.now());
  private readonly _skewMs = signal(0);
  private readonly _busy = signal(false);
  private readonly _error = signal<ApiError | null>(null);
  private ticker: ReturnType<typeof setInterval> | null = null;

  readonly state = this._state.asReadonly();
  readonly running = computed(() => this._state().running);
  readonly busy = this._busy.asReadonly();
  readonly error = this._error.asReadonly();

  readonly elapsedSeconds = computed(() => {
    const { running, startedAt } = this._state();
    if (!running || !startedAt) return 0;
    const started = Date.parse(startedAt);
    if (Number.isNaN(started)) return 0;
    return Math.max(0, Math.floor((this._tick() + this._skewMs() - started) / 1000));
  });

  constructor() {
    this.realtime.events$.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (event.type === 'timer.updated') this.apply(event.timer, event.sentAt);
    });
    this.realtime.resync$.pipe(takeUntilDestroyed()).subscribe(() => void this.load());
    inject(DestroyRef).onDestroy(() => this.stopTicker());
  }

  async load(): Promise<void> {
    try {
      this.apply(await this.api.invoke(getTimer, {}));
      this._error.set(null);
    } catch (error) {
      this._error.set(toApiError(error));
    }
  }

  start(projectId: string, note?: string): Promise<void> {
    return this.run(async () => {
      this.apply(
        await this.api.invoke(startTimer, {
          body: {
            projectId,
            note: note?.trim() || undefined,
            utcOffsetMinutes: -new Date(this.now()).getTimezoneOffset(),
          },
        }),
      );
    });
  }

  /** Stops the timer; the booked entries are merged into the entries store. */
  async stop(): Promise<StopTimerResponse> {
    let result!: StopTimerResponse;
    await this.run(async () => {
      result = await this.api.invoke(stopTimer, {});
      this.apply(result.timer);
      this.entries.upsertMany(result.entries);
    });
    return result;
  }

  discard(): Promise<void> {
    return this.run(async () => {
      await this.api.invoke(discardTimer, {});
      this.apply(IDLE);
    });
  }

  update(patch: UpdateTimerRequest): Promise<void> {
    return this.run(async () => {
      this.apply(await this.api.invoke(updateTimer, { body: patch }));
    });
  }

  /** Applies a server snapshot (REST response or realtime event). */
  apply(state: TimerState, eventSentAt?: string): void {
    const serverTime = Date.parse(state.serverTime ?? eventSentAt ?? '');
    if (!Number.isNaN(serverTime)) this._skewMs.set(serverTime - this.now());
    this._state.set(state);
    this._tick.set(this.now());
    if (state.running) this.startTicker();
    else this.stopTicker();
  }

  reset(): void {
    this.apply(IDLE);
    this._error.set(null);
  }

  private startTicker(): void {
    if (this.ticker !== null) return;
    this.ticker = setInterval(() => this._tick.set(this.now()), TICK_MS);
  }

  private stopTicker(): void {
    if (this.ticker !== null) clearInterval(this.ticker);
    this.ticker = null;
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this._busy.set(true);
    this._error.set(null);
    try {
      await action();
    } catch (error) {
      const apiError = toApiError(error);
      this._error.set(apiError);
      // The server's view wins when our own was stale (e.g. started on another device).
      if (apiError.hasCode('TIMER_ALREADY_RUNNING', 'TIMER_NOT_RUNNING')) void this.load();
      throw apiError;
    } finally {
      this._busy.set(false);
    }
  }
}
