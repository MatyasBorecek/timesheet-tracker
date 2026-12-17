import { DestroyRef, Injectable, InjectionToken, inject, signal } from '@angular/core';
import { Subject } from 'rxjs';
import type { RealtimeCommand } from '../api/generated';
import { AuthService } from '../auth/auth.service';
import { NOW } from '../time/now';
import { StintEvent, parseRealtimeFrame } from './events';

/** The subset of `WebSocket` the service uses (lets tests inject a fake). */
export interface SocketLike {
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export const WS_FACTORY = new InjectionToken<(url: string) => SocketLike>('WS_FACTORY', {
  providedIn: 'root',
  factory: () => (url) => new WebSocket(url) as unknown as SocketLike,
});

export const WS_URL = new InjectionToken<string>('WS_URL', {
  providedIn: 'root',
  factory: () => {
    const { protocol, host } = globalThis.location;
    return `${protocol === 'https:' ? 'wss:' : 'ws:'}//${host}/api/v1/ws`;
  },
});

export const RANDOM = new InjectionToken<() => number>('RANDOM', {
  providedIn: 'root',
  factory: () => Math.random,
});

export type RealtimeStatus = 'idle' | 'connecting' | 'open' | 'reconnecting';

export const PING_INTERVAL_MS = 25_000;
export const SILENCE_LIMIT_MS = 60_000;
export const BACKOFF_BASE_MS = 500;
export const BACKOFF_MAX_MS = 30_000;
/** Immediate refresh-and-reconnect attempts after close 4401 before falling back to backoff. */
const MAX_AUTH_RETRIES = 2;

/**
 * WebSocket client for `GET /api/v1/ws` (docs/realtime.md): first-frame auth, 25 s ping,
 * exponential backoff with jitter, token refresh on 4401.
 */
@Injectable({ providedIn: 'root' })
export class RealtimeService {
  private readonly auth = inject(AuthService);
  private readonly factory = inject(WS_FACTORY);
  private readonly url = inject(WS_URL);
  private readonly random = inject(RANDOM);
  private readonly now = inject(NOW);

  private readonly _status = signal<RealtimeStatus>('idle');
  private readonly _events = new Subject<StintEvent>();
  private readonly _resync = new Subject<void>();

  readonly status = this._status.asReadonly();
  /** Data events (control frames are consumed internally). */
  readonly events$ = this._events.asObservable();
  /** Emits after every authenticated handshake: events are not replayed, so refetch. */
  readonly resync$ = this._resync.asObservable();

  private wanted = false;
  private socket: SocketLike | null = null;
  private generation = 0;
  private attempt = 0;
  private authRetries = 0;
  private hasConnectedBefore = false;
  private lastFrameAt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    // The socket authenticates once (docs/realtime.md); rotated tokens only matter on reconnect.
    inject(DestroyRef).onDestroy(() => this.disconnect());
  }

  connect(): void {
    if (this.wanted) return;
    this.wanted = true;
    this.attempt = 0;
    this.authRetries = 0;
    void this.open();
  }

  disconnect(): void {
    this.wanted = false;
    this.clearTimers();
    this.generation++;
    const socket = this.socket;
    this.socket = null;
    this.hasConnectedBefore = false;
    this._status.set('idle');
    if (socket) {
      detach(socket);
      socket.close(1000, 'client disconnect');
    }
  }

  /** Delay before reconnect attempt number `attempt` (0-based), with jitter in [50 %, 100 %]. */
  backoffDelay(attempt: number): number {
    const ceiling = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** attempt);
    return Math.round(ceiling * (0.5 + this.random() * 0.5));
  }

  private async open(): Promise<void> {
    if (!this.wanted || this.socket) return;
    this._status.set(this.hasConnectedBefore || this.attempt > 0 ? 'reconnecting' : 'connecting');

    let token: string;
    try {
      token = await this.auth.ensureFreshToken();
    } catch {
      this.scheduleReconnect();
      return;
    }
    if (!this.wanted || this.socket) return;

    const generation = ++this.generation;
    const socket = this.factory(this.url);
    this.socket = socket;
    socket.onopen = () => {
      if (generation === this.generation) this.send({ type: 'auth', token });
    };
    socket.onmessage = (event) => {
      if (generation === this.generation) this.onFrame(event.data);
    };
    socket.onclose = (event) => {
      if (generation === this.generation) this.onClose(event.code);
    };
    socket.onerror = () => {
      /* a close event always follows */
    };
  }

  private onFrame(raw: unknown): void {
    const frame = parseRealtimeFrame(raw);
    if (!frame) return;
    this.lastFrameAt = this.now();
    switch (frame.type) {
      case 'auth.ok': {
        this.hasConnectedBefore = true;
        this.attempt = 0;
        this.authRetries = 0;
        this._status.set('open');
        this.startPing();
        // Events are not replayed: anything that changed between the initial REST loads and
        // this handshake (or during an outage) is only visible through a refetch.
        this._resync.next();
        return;
      }
      case 'pong':
        return;
      default:
        this._events.next(frame);
    }
  }

  private onClose(code: number): void {
    this.socket = null;
    this.stopPing();
    if (!this.wanted) return;
    this._status.set('reconnecting');

    if (code === 4401 && this.authRetries < MAX_AUTH_RETRIES) {
      this.authRetries++;
      this.auth.refresh().then(
        () => void this.open(),
        () => this.scheduleReconnect(),
      );
      return;
    }
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (!this.wanted) return;
    // A rejected refresh ends the session; nothing to reconnect to until the user signs in.
    if (!this.auth.isAuthenticated()) {
      this._status.set('idle');
      return;
    }
    this._status.set('reconnecting');
    const delay = this.backoffDelay(this.attempt++);
    this.clearReconnectTimer();
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.open();
    }, delay);
  }

  private startPing(): void {
    this.stopPing();
    this.lastFrameAt = this.now();
    this.pingTimer = setInterval(() => {
      if (this.now() - this.lastFrameAt > SILENCE_LIMIT_MS) {
        // Half-open connection: drop it and let the close handler reconnect.
        const dead = this.socket;
        if (dead) {
          detach(dead);
          dead.close(4000, 'silent');
        }
        this.onClose(4000);
        return;
      }
      this.send({ type: 'ping' });
    }, PING_INTERVAL_MS);
  }

  private send(command: RealtimeCommand): void {
    this.socket?.send(JSON.stringify(command));
  }

  private stopPing(): void {
    if (this.pingTimer !== null) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
  }

  private clearTimers(): void {
    this.stopPing();
    this.clearReconnectTimer();
  }
}

function detach(socket: SocketLike): void {
  socket.onopen = null;
  socket.onmessage = null;
  socket.onclose = null;
  socket.onerror = null;
}
