import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { TimeEntry, TimerState, provideApiConfiguration } from '../core/api/generated';
import { StintEvent } from '../core/realtime/events';
import { RealtimeService } from '../core/realtime/realtime.service';
import { EntriesStore } from './entries.store';
import { TimerStore } from './timer.store';

const T0 = Date.parse('2026-03-10T12:00:00Z');

const entry = (id: string, startMinute: number): TimeEntry => ({
  id,
  date: '2026-03-10',
  startMinute,
  durationMinutes: 30,
  projectId: 'p1',
  note: '',
  source: 'timer',
  createdAt: '2026-03-10T12:00:00Z',
  updatedAt: '2026-03-10T12:00:00Z',
});

const problem = (code: string, status: number) => ({
  type: 'about:blank',
  title: code,
  status,
  code,
});

describe('TimerStore', () => {
  let store: TimerStore;
  let http: HttpTestingController;
  let events$: Subject<StintEvent>;
  let resync$: Subject<void>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    events$ = new Subject<StintEvent>();
    resync$ = new Subject<void>();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideApiConfiguration('/api/v1'),
        { provide: RealtimeService, useValue: { events$, resync$ } },
      ],
    });
    store = TestBed.inject(TimerStore);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule(); // destroys the store and its ticker
    vi.useRealTimers();
  });

  const expectReq = (method: string, url: string) =>
    http.expectOne((r) => r.method === method && r.url === url);

  const running = (extra: Partial<TimerState> = {}): TimerState => ({
    running: true,
    projectId: 'p1',
    note: 'work',
    startedAt: new Date(T0 - 60_000).toISOString(),
    serverTime: new Date(T0).toISOString(),
    ...extra,
  });

  async function loadState(state: TimerState): Promise<void> {
    const loading = store.load();
    expectReq('GET', '/api/v1/timer').flush(state);
    await loading;
  }

  describe('load', () => {
    it('is idle by default', () => {
      expect(store.running()).toBe(false);
      expect(store.elapsedSeconds()).toBe(0);
    });

    it('loads an idle timer', async () => {
      await loadState({ running: false });
      expect(store.running()).toBe(false);
      expect(store.elapsedSeconds()).toBe(0);
      expect(store.error()).toBeNull();
    });

    it('loads a running timer and ticks every second', async () => {
      await loadState(running());
      expect(store.running()).toBe(true);
      expect(store.state().projectId).toBe('p1');
      expect(store.elapsedSeconds()).toBe(60);

      await vi.advanceTimersByTimeAsync(3000);
      expect(store.elapsedSeconds()).toBe(63);
    });

    it('stops ticking once the timer is idle', async () => {
      await loadState(running());
      expect(vi.getTimerCount()).toBe(1);
      store.apply({ running: false });
      expect(vi.getTimerCount()).toBe(0);
      expect(store.elapsedSeconds()).toBe(0);
    });

    it('records a failure as error state', async () => {
      const loading = store.load();
      expectReq('GET', '/api/v1/timer').flush(problem('INTERNAL', 500), {
        status: 500,
        statusText: 'Server Error',
      });
      await loading;
      expect(store.error()?.code).toBe('INTERNAL');
      expect(store.running()).toBe(false);
    });
  });

  describe('elapsedSeconds clock skew', () => {
    it('corrects for a device clock that is behind the server', async () => {
      // Server says it is T0 + 10 s while this device still reads T0: the timer started at T0 server time.
      await loadState(
        running({
          startedAt: new Date(T0).toISOString(),
          serverTime: new Date(T0 + 10_000).toISOString(),
        }),
      );
      expect(store.elapsedSeconds()).toBe(10);
      await vi.advanceTimersByTimeAsync(5000);
      expect(store.elapsedSeconds()).toBe(15);
    });

    it('corrects for a device clock that is ahead of the server', async () => {
      await loadState(
        running({
          startedAt: new Date(T0).toISOString(),
          serverTime: new Date(T0 - 30_000).toISOString(),
        }),
      );
      // Server clock is 30 s behind the device and the timer starts "now" by the server's clock.
      expect(store.elapsedSeconds()).toBe(0);
      await vi.advanceTimersByTimeAsync(4000);
      expect(store.elapsedSeconds()).toBe(0);
    });

    it('never reports a negative duration', async () => {
      await loadState(
        running({
          startedAt: new Date(T0 + 120_000).toISOString(),
          serverTime: new Date(T0).toISOString(),
        }),
      );
      expect(store.elapsedSeconds()).toBe(0);
    });

    it('floors partial seconds', async () => {
      await loadState(
        running({ startedAt: new Date(T0 - 1999).toISOString(), serverTime: undefined }),
      );
      expect(store.elapsedSeconds()).toBe(1);
    });

    it('uses the event sentAt as server time when the snapshot has none', () => {
      store.apply(
        running({ startedAt: new Date(T0).toISOString(), serverTime: undefined }),
        new Date(T0 + 20_000).toISOString(),
      );
      expect(store.elapsedSeconds()).toBe(20);
    });
  });

  describe('start', () => {
    it('posts project, trimmed note and the local UTC offset, then runs', async () => {
      const starting = store.start('p1', '  deep work  ');
      expect(store.busy()).toBe(true);
      const req = expectReq('POST', '/api/v1/timer/start');
      expect(req.request.body).toEqual({
        projectId: 'p1',
        note: 'deep work',
        utcOffsetMinutes: -new Date(T0).getTimezoneOffset(),
      });
      req.flush(running({ note: 'deep work' }));
      await starting;

      expect(store.busy()).toBe(false);
      expect(store.running()).toBe(true);
      expect(store.state().note).toBe('deep work');
    });

    it('omits a blank note', async () => {
      const starting = store.start('p1', '   ');
      const req = expectReq('POST', '/api/v1/timer/start');
      expect((req.request.body as { note?: string }).note).toBeUndefined();
      req.flush(running());
      await starting;
    });

    it('reloads the server state on TIMER_ALREADY_RUNNING', async () => {
      const starting = store.start('p1');
      expectReq('POST', '/api/v1/timer/start').flush(problem('TIMER_ALREADY_RUNNING', 409), {
        status: 409,
        statusText: 'Conflict',
      });
      await expect(starting).rejects.toMatchObject({ code: 'TIMER_ALREADY_RUNNING' });
      expect(store.error()?.code).toBe('TIMER_ALREADY_RUNNING');
      expect(store.busy()).toBe(false);

      expectReq('GET', '/api/v1/timer').flush(running({ projectId: 'other' }));
      await vi.waitFor(() => expect(store.state().projectId).toBe('other'));
      expect(store.running()).toBe(true);
    });

    it('does not reload on other errors', async () => {
      const starting = store.start('p1');
      expectReq('POST', '/api/v1/timer/start').flush(problem('NOT_FOUND', 404), {
        status: 404,
        statusText: 'Not Found',
      });
      await expect(starting).rejects.toMatchObject({ code: 'NOT_FOUND' });
      http.expectNone('/api/v1/timer');
      expect(store.running()).toBe(false);
    });
  });

  describe('stop', () => {
    it('idles the timer and pushes booked entries into the entries store', async () => {
      await loadState(running());
      const stopping = store.stop();
      expectReq('POST', '/api/v1/timer/stop').flush({
        timer: { running: false },
        entries: [entry('e1', 540), entry('e2', 600)],
      });
      const result = await stopping;

      expect(result.entries).toHaveLength(2);
      expect(store.running()).toBe(false);
      expect(store.elapsedSeconds()).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
      expect(
        TestBed.inject(EntriesStore)
          .entries()
          .map((e) => e.id),
      ).toEqual(['e1', 'e2']);
    });

    it('handles a stop that booked nothing', async () => {
      await loadState(running());
      const stopping = store.stop();
      expectReq('POST', '/api/v1/timer/stop').flush({ timer: { running: false }, entries: [] });
      expect((await stopping).entries).toEqual([]);
      expect(TestBed.inject(EntriesStore).entries()).toEqual([]);
    });

    it('reloads on TIMER_NOT_RUNNING', async () => {
      await loadState(running());
      const stopping = store.stop();
      expectReq('POST', '/api/v1/timer/stop').flush(problem('TIMER_NOT_RUNNING', 409), {
        status: 409,
        statusText: 'Conflict',
      });
      await expect(stopping).rejects.toMatchObject({ code: 'TIMER_NOT_RUNNING' });
      expectReq('GET', '/api/v1/timer').flush({ running: false });
      await vi.waitFor(() => expect(store.running()).toBe(false));
    });
  });

  describe('discard and update', () => {
    it('discard calls DELETE and goes idle', async () => {
      await loadState(running());
      const discarding = store.discard();
      expectReq('DELETE', '/api/v1/timer').flush(null, { status: 204, statusText: 'No Content' });
      await discarding;
      expect(store.running()).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('update patches the running timer and applies the response', async () => {
      await loadState(running());
      const updating = store.update({ note: 'new note' });
      const req = expectReq('PATCH', '/api/v1/timer');
      expect(req.request.body).toEqual({ note: 'new note' });
      req.flush(running({ note: 'new note' }));
      await updating;
      expect(store.state().note).toBe('new note');
      expect(store.running()).toBe(true);
    });

    it('surfaces update failures as error state and rejects', async () => {
      await loadState(running());
      const updating = store.update({ projectId: 'gone' });
      expectReq('PATCH', '/api/v1/timer').flush(problem('PROJECT_ARCHIVED', 409), {
        status: 409,
        statusText: 'Conflict',
      });
      await expect(updating).rejects.toMatchObject({ code: 'PROJECT_ARCHIVED' });
      expect(store.error()?.code).toBe('PROJECT_ARCHIVED');
      expect(store.state().projectId).toBe('p1');
    });
  });

  describe('realtime', () => {
    it('timer.updated starts the clock on this device', () => {
      events$.next({
        type: 'timer.updated',
        sentAt: new Date(T0).toISOString(),
        timer: running({ serverTime: undefined, startedAt: new Date(T0 - 5000).toISOString() }),
      });
      expect(store.running()).toBe(true);
      expect(store.elapsedSeconds()).toBe(5);
    });

    it('timer.updated with an idle timer stops it', async () => {
      await loadState(running());
      events$.next({
        type: 'timer.updated',
        sentAt: new Date(T0).toISOString(),
        timer: { running: false },
      });
      expect(store.running()).toBe(false);
    });

    it('ignores non-timer events', async () => {
      await loadState(running());
      events$.next({ type: 'entry.deleted', sentAt: new Date(T0).toISOString(), id: 'x' });
      expect(store.running()).toBe(true);
    });

    it('resync reloads the timer', async () => {
      resync$.next();
      expectReq('GET', '/api/v1/timer').flush(running());
      await vi.waitFor(() => expect(store.running()).toBe(true));
    });
  });

  it('reset returns to idle and clears the error', async () => {
    await loadState(running());
    store.reset();
    expect(store.running()).toBe(false);
    expect(store.error()).toBeNull();
  });
});
