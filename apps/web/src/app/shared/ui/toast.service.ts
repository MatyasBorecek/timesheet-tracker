import { Injectable, signal } from '@angular/core';
import { errorMessage } from '../../core/api/api-error';

export type ToastKind = 'info' | 'live' | 'warn' | 'bad';

export interface ToastAction {
  readonly label: string;
  readonly run: () => void;
}

export interface Toast {
  readonly id: number;
  readonly kind: ToastKind;
  readonly message: string;
  readonly action?: ToastAction;
}

export interface ToastOptions {
  readonly kind?: ToastKind;
  readonly action?: ToastAction;
  /** Milliseconds before it disappears; `0` keeps it until dismissed. Default 5000. */
  readonly ttl?: number;
}

const MAX_TOASTS = 3;
const DEFAULT_TTL = 5000;
const MIN_RESUME = 1200;

interface Timer {
  handle: ReturnType<typeof setTimeout> | null;
  remaining: number;
  startedAt: number;
}

/** Transient notifications (bottom of the screen, above the timer dock). Plain text only. */
@Injectable({ providedIn: 'root' })
export class ToastService {
  private readonly items = signal<readonly Toast[]>([]);
  private readonly timers = new Map<number, Timer>();
  private nextId = 1;

  readonly toasts = this.items.asReadonly();

  show(message: string, options: ToastOptions = {}): number {
    const id = this.nextId++;
    const toast: Toast = { id, kind: options.kind ?? 'info', message, action: options.action };
    const next = [...this.items(), toast];
    for (const dropped of next.slice(0, Math.max(0, next.length - MAX_TOASTS)))
      this.clearTimer(dropped.id);
    this.items.set(next.slice(-MAX_TOASTS));
    const ttl = options.ttl ?? DEFAULT_TTL;
    if (ttl > 0) {
      this.timers.set(id, { handle: null, remaining: ttl, startedAt: 0 });
      this.resume(id);
    }
    return id;
  }

  success(message: string, action?: ToastAction): number {
    return this.show(message, { kind: 'live', action });
  }

  warn(message: string, action?: ToastAction): number {
    return this.show(message, { kind: 'warn', action });
  }

  /** Shows an API/problem+json error using its user-facing message. */
  error(error: unknown, prefix?: string): number {
    const text = errorMessage(error);
    return this.show(prefix ? `${prefix} ${text}` : text, { kind: 'bad', ttl: 8000 });
  }

  dismiss(id: number): void {
    this.clearTimer(id);
    this.items.update((list) => list.filter((t) => t.id !== id));
  }

  /** Runs the toast's action (e.g. Undo) and closes it. */
  act(id: number): void {
    const toast = this.items().find((t) => t.id === id);
    this.dismiss(id);
    toast?.action?.run();
  }

  pause(id: number): void {
    const timer = this.timers.get(id);
    if (!timer?.handle) return;
    clearTimeout(timer.handle);
    timer.handle = null;
    timer.remaining -= Date.now() - timer.startedAt;
  }

  resume(id: number): void {
    const timer = this.timers.get(id);
    if (!timer || timer.handle) return;
    timer.remaining = Math.max(MIN_RESUME, timer.remaining);
    timer.startedAt = Date.now();
    timer.handle = setTimeout(() => this.dismiss(id), timer.remaining);
  }

  clear(): void {
    for (const id of [...this.timers.keys()]) this.clearTimer(id);
    this.items.set([]);
  }

  private clearTimer(id: number): void {
    const timer = this.timers.get(id);
    if (timer?.handle) clearTimeout(timer.handle);
    this.timers.delete(id);
  }
}
