import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { NOW } from '../time/now';
import type { StintEvent } from './events';
import {
  BACKOFF_MAX_MS,
  PING_INTERVAL_MS,
  RANDOM,
  RealtimeService,
  SocketLike,
  WS_FACTORY,
  WS_URL,
} from './realtime.service';

const URL = 'ws://test.local/api/v1/ws';
const sentAt = '2025-03-24T09:00:00.000Z';

class FakeSocket implements SocketLike {
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  readonly sent: string[] = [];
  readonly closeCalls: { code?: number; reason?: string }[] = [];

  constructor(readonly url: string) {}

  send(data: string): void {
    this.sent.push(data);
  }

  close(code?: number, reason?: string): void {
    this.closeCalls.push({ code, reason });
  }

  /** Server side helpers. */
  open(): void {
    this.onopen?.({});
  }

  receive(frame: object | string): void {
    this.onmessage?.({ data: typeof frame === 'string' ? frame : JSON.stringify(frame) });
  }

  serverClose(code: number): void {
    this.onclose?.({ code });
  }

  frames(): unknown[] {
    return this.sent.map((s) => JSON.parse(s) as unknown);
  }

  pings(): number {
    return this.frames().filter((f) => (f as { type: string }).type === 'ping').length;
  }
}

describe('RealtimeService', () => {
  let sockets: FakeSocket[];
  let randomValue: number;
  let currentToken: string;
  let authenticated: ReturnType<typeof signal<boolean>>;
  let tokenIssued: Subject<string>;
  let ensureFreshToken: ReturnType<typeof vi.fn<() => Promise<string>>>;
  let refresh: ReturnType<typeof vi.fn<() => Promise<string>>>;
  let service: RealtimeService;

  const flush = async (): Promise<void> => {
    await vi.advanceTimersByTimeAsync(0);
  };
  const last = (): FakeSocket => sockets[sockets.length - 1];

  beforeEach(() => {
    vi.useFakeTimers();
    sockets = [];
    randomValue = 0.5;
    currentToken = 'tok-A';
    authenticated = signal(true);
    tokenIssued = new Subject<string>();
    ensureFreshToken = vi.fn(() => Promise.resolve(currentToken));
    refresh = vi.fn(() => {
      currentToken = 'tok-B';
      return Promise.resolve(currentToken);
    });

    TestBed.configureTestingModule({
      providers: [
        {
          provide: AuthService,
          useValue: {
            tokenIssued$: tokenIssued.asObservable(),
            ensureFreshToken,
            refresh,
            isAuthenticated: authenticated.asReadonly(),
          },
        },
        {
          provide: WS_FACTORY,
          useValue: (url: string): SocketLike => {
            const socket = new FakeSocket(url);
            sockets.push(socket);
            return socket;
          },
        },
        { provide: WS_URL, useValue: URL },
        { provide: RANDOM, useValue: () => randomValue },
        { provide: NOW, useValue: () => Date.now() },
      ],
    });
    service = TestBed.inject(RealtimeService);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
  });

  /** connect → socket open → auth.ok */
  async function connectAndAuth(): Promise<FakeSocket> {
    service.connect();
    await flush();
    const socket = last();
    socket.open();
    socket.receive({ type: 'auth.ok', sentAt });
    return socket;
  }

  describe('handshake', () => {
    it('opens the socket and sends the auth frame first, with the token', async () => {
      expect(service.status()).toBe('idle');
      service.connect();
      expect(service.status()).toBe('connecting');
      await flush();

      expect(sockets).toHaveLength(1);
      expect(sockets[0].url).toBe(URL);
      expect(sockets[0].sent).toEqual([]); // nothing before onopen
      sockets[0].open();
      expect(sockets[0].frames()).toEqual([{ type: 'auth', token: 'tok-A' }]);
      expect(service.status()).toBe('connecting');
    });

    it('auth.ok switches the status to open', async () => {
      await connectAndAuth();
      expect(service.status()).toBe('open');
    });

    it('connect() is idempotent while connected', async () => {
      await connectAndAuth();
      service.connect();
      await flush();
      expect(sockets).toHaveLength(1);
    });

    it('retries with backoff when the token cannot be obtained', async () => {
      ensureFreshToken.mockRejectedValueOnce(new Error('offline'));
      service.connect();
      await flush();
      expect(sockets).toHaveLength(0);
      expect(service.status()).toBe('reconnecting');

      await vi.advanceTimersByTimeAsync(374);
      expect(sockets).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(1);
      expect(sockets).toHaveLength(1);
    });
  });

  describe('frames', () => {
    it('events$ emits typed data events and swallows control frames', async () => {
      const events: StintEvent[] = [];
      service.events$.subscribe((e) => events.push(e));
      const socket = await connectAndAuth();

      socket.receive({ type: 'pong', sentAt });
      socket.receive({ type: 'entry.deleted', sentAt, id: 'e1' });
      socket.receive({
        type: 'project.upserted',
        sentAt,
        project: { id: 'p1', name: 'Stint', color: '#336699' },
      });

      expect(events).toEqual([
        { type: 'entry.deleted', sentAt, id: 'e1' },
        {
          type: 'project.upserted',
          sentAt,
          project: { id: 'p1', name: 'Stint', color: '#336699' },
        },
      ]);
    });

    it('ignores invalid frames without changing state', async () => {
      const events: StintEvent[] = [];
      service.events$.subscribe((e) => events.push(e));
      const socket = await connectAndAuth();

      socket.receive('not json');
      socket.receive({ type: 'entry.created', sentAt });
      socket.receive({ type: 'mystery', sentAt });
      socket.receive('[]');

      expect(events).toEqual([]);
      expect(service.status()).toBe('open');
    });
  });

  describe('heartbeat', () => {
    it('pings every 25 s while open', async () => {
      const socket = await connectAndAuth();
      await vi.advanceTimersByTimeAsync(PING_INTERVAL_MS - 1);
      expect(socket.pings()).toBe(0);
      await vi.advanceTimersByTimeAsync(1);
      expect(socket.pings()).toBe(1);
      socket.receive({ type: 'pong', sentAt });
      await vi.advanceTimersByTimeAsync(PING_INTERVAL_MS);
      expect(socket.pings()).toBe(2);
    });

    it('keeps a connection that answers pings alive', async () => {
      const socket = await connectAndAuth();
      for (let i = 0; i < 8; i++) {
        await vi.advanceTimersByTimeAsync(PING_INTERVAL_MS);
        socket.receive({ type: 'pong', sentAt });
      }
      expect(socket.closeCalls).toEqual([]);
      expect(socket.pings()).toBe(8);
    });

    it('closes a connection that has been silent for more than 60 s', async () => {
      const socket = await connectAndAuth();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(socket.closeCalls).toEqual([]);
      expect(socket.pings()).toBe(2);
      await vi.advanceTimersByTimeAsync(15_000); // next tick at 75 s
      expect(socket.closeCalls).toEqual([{ code: 4000, reason: 'silent' }]);
      expect(socket.pings()).toBe(2);

      // No close event from the dead peer is needed: the reconnect is scheduled right away.
      expect(service.status()).toBe('reconnecting');
      await vi.advanceTimersByTimeAsync(375);
      expect(sockets).toHaveLength(2);
    });

    it('stops pinging after the socket closed', async () => {
      const socket = await connectAndAuth();
      socket.serverClose(1006);
      await vi.advanceTimersByTimeAsync(PING_INTERVAL_MS * 3);
      expect(socket.pings()).toBe(0);
    });
  });

  describe('reconnect', () => {
    it.each([
      [0.5, 0, 375],
      [0.5, 1, 750],
      [0.5, 2, 1500],
      [0.5, 3, 3000],
      [0.5, 4, 6000],
      [0.5, 5, 12000],
      [0.5, 6, 22500], // 32 s ceiling capped to 30 s
      [0.5, 20, 22500],
      [0, 0, 250],
      [0, 10, 15000],
      [1, 0, 500],
      [1, 5, 16000],
      [1, 10, BACKOFF_MAX_MS],
    ])('backoffDelay with random=%d, attempt=%i is %i ms', (random, attempt, expected) => {
      randomValue = random;
      expect(service.backoffDelay(attempt)).toBe(expected);
    });

    it('never exceeds the 30 s cap', () => {
      randomValue = 0.999_999;
      for (let attempt = 0; attempt < 40; attempt++) {
        expect(service.backoffDelay(attempt)).toBeLessThanOrEqual(BACKOFF_MAX_MS);
      }
    });

    it('reconnects with growing backoff and resets it after auth.ok', async () => {
      const first = await connectAndAuth();
      first.serverClose(1006);
      expect(service.status()).toBe('reconnecting');

      await vi.advanceTimersByTimeAsync(374);
      expect(sockets).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(sockets).toHaveLength(2);
      expect(service.status()).toBe('reconnecting');

      last().serverClose(1006); // failed before opening
      await vi.advanceTimersByTimeAsync(749);
      expect(sockets).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(sockets).toHaveLength(3);

      last().serverClose(1006);
      await vi.advanceTimersByTimeAsync(1499);
      expect(sockets).toHaveLength(3);
      await vi.advanceTimersByTimeAsync(1);
      expect(sockets).toHaveLength(4);

      last().open();
      expect(last().frames()).toEqual([{ type: 'auth', token: 'tok-A' }]);
      last().receive({ type: 'auth.ok', sentAt });
      expect(service.status()).toBe('open');

      last().serverClose(1006);
      await vi.advanceTimersByTimeAsync(375); // back to attempt 0
      expect(sockets).toHaveLength(5);
    });

    it('resync$ emits after every authenticated handshake, first connection included', async () => {
      let resyncs = 0;
      service.resync$.subscribe(() => resyncs++);
      const first = await connectAndAuth();
      expect(resyncs).toBe(1);

      first.serverClose(1006);
      await vi.advanceTimersByTimeAsync(375);
      last().open();
      expect(resyncs).toBe(1);
      last().receive({ type: 'auth.ok', sentAt });
      expect(resyncs).toBe(2);
    });

    it('goes idle instead of reconnecting once signed out', async () => {
      const socket = await connectAndAuth();
      authenticated.set(false);
      socket.serverClose(1006);
      expect(service.status()).toBe('idle');
      await vi.advanceTimersByTimeAsync(BACKOFF_MAX_MS * 2);
      expect(sockets).toHaveLength(1);
    });
  });

  describe('close 4401', () => {
    it('refreshes the token and reconnects immediately with the new token', async () => {
      const socket = await connectAndAuth();
      socket.serverClose(4401);
      expect(service.status()).toBe('reconnecting');
      expect(refresh).toHaveBeenCalledTimes(1);
      await flush();

      expect(sockets).toHaveLength(2);
      last().open();
      expect(last().frames()).toEqual([{ type: 'auth', token: 'tok-B' }]);
    });

    it('falls back to backoff after two consecutive 4401s', async () => {
      await connectAndAuth();
      last().serverClose(4401);
      await flush();
      expect(sockets).toHaveLength(2);
      last().open();
      last().serverClose(4401);
      await flush();
      expect(sockets).toHaveLength(3);
      last().open();
      last().serverClose(4401);
      await flush();

      expect(refresh).toHaveBeenCalledTimes(2);
      expect(sockets).toHaveLength(3);
      await vi.advanceTimersByTimeAsync(375);
      expect(sockets).toHaveLength(4);
    });

    it('stops when the refresh is rejected and the session ended', async () => {
      refresh.mockImplementationOnce(() => {
        authenticated.set(false);
        return Promise.reject(new Error('rejected'));
      });
      const socket = await connectAndAuth();
      socket.serverClose(4401);
      await flush();
      expect(service.status()).toBe('idle');
      await vi.advanceTimersByTimeAsync(BACKOFF_MAX_MS * 2);
      expect(sockets).toHaveLength(1);
    });
  });

  describe('token rotation', () => {
    it('never sends a second auth frame on an open socket', async () => {
      const socket = await connectAndAuth();
      tokenIssued.next('tok-C');
      expect(socket.frames()).toEqual([{ type: 'auth', token: 'tok-A' }]);
    });
  });

  describe('disconnect', () => {
    it('closes the socket with 1000, goes idle and detaches handlers', async () => {
      const socket = await connectAndAuth();
      service.disconnect();
      expect(socket.closeCalls).toEqual([{ code: 1000, reason: 'client disconnect' }]);
      expect(service.status()).toBe('idle');
      expect(socket.onmessage).toBeNull();
      expect(socket.onclose).toBeNull();
    });

    it('stops reconnecting, including a pending backoff timer', async () => {
      const socket = await connectAndAuth();
      socket.serverClose(1006);
      expect(service.status()).toBe('reconnecting');
      service.disconnect();
      await vi.advanceTimersByTimeAsync(BACKOFF_MAX_MS * 2);
      expect(sockets).toHaveLength(1);
      expect(service.status()).toBe('idle');
    });

    it('stops pinging', async () => {
      const socket = await connectAndAuth();
      service.disconnect();
      await vi.advanceTimersByTimeAsync(PING_INTERVAL_MS * 4);
      expect(socket.pings()).toBe(0);
    });

    it('does not open a socket when disconnected while the token is pending', async () => {
      service.connect();
      service.disconnect();
      await flush();
      expect(sockets).toHaveLength(0);
      expect(service.status()).toBe('idle');
    });

    it('can connect again; every handshake resyncs', async () => {
      let resyncs = 0;
      service.resync$.subscribe(() => resyncs++);
      await connectAndAuth();
      service.disconnect();
      await connectAndAuth();
      expect(sockets).toHaveLength(2);
      expect(service.status()).toBe('open');
      expect(resyncs).toBe(2);
    });
  });
});
