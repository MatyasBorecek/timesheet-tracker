import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { TimeEntry, WeekSummary, provideApiConfiguration } from '../core/api/generated';
import { StintEvent } from '../core/realtime/events';
import { RealtimeService } from '../core/realtime/realtime.service';
import { WEEK_REFRESH_DEBOUNCE_MS, WeekStore } from './week.store';

const WEEK = '2026-03-09'; // Monday
const sentAt = '2026-03-10T10:00:00Z';

const summary = (total: number, weekStart = WEEK): WeekSummary => ({
  weekStart,
  weekEnd: '2026-03-15',
  targetMinutes: 2400,
  totalMinutes: total,
  byProject: total ? [{ projectId: 'p1', minutes: total }] : [],
  days: [],
});

const entry = (date: string): TimeEntry => ({
  id: 'e1',
  date,
  startMinute: 540,
  durationMinutes: 60,
  projectId: 'p1',
  note: '',
  source: 'manual',
  createdAt: sentAt,
  updatedAt: sentAt,
});

describe('WeekStore', () => {
  let store: WeekStore;
  let http: HttpTestingController;
  let events$: Subject<StintEvent>;
  let resync$: Subject<void>;

  beforeEach(() => {
    vi.useFakeTimers();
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
    store = TestBed.inject(WeekStore);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
    vi.useRealTimers();
  });

  const weekReqs = () => http.match((r) => r.method === 'GET' && r.url === '/api/v1/reports/week');
  const expectWeek = () =>
    http.expectOne((r) => r.method === 'GET' && r.url === '/api/v1/reports/week');

  async function loadWeek(total = 60): Promise<void> {
    const loading = store.load(WEEK);
    const req = expectWeek();
    expect(req.request.params.get('weekStart')).toBe(WEEK);
    req.flush(summary(total));
    await loading;
  }

  it('load fetches the summary for the week', async () => {
    const loading = store.load(WEEK);
    expect(store.loading()).toBe(true);
    expect(store.weekStart()).toBe(WEEK);
    expectWeek().flush(summary(90));
    await loading;

    expect(store.loading()).toBe(false);
    expect(store.summary()?.totalMinutes).toBe(90);
    expect(store.error()).toBeNull();
  });

  it('exposes an error and keeps no summary on failure', async () => {
    const loading = store.load(WEEK);
    expectWeek().flush(
      { type: 'about:blank', title: 'INTERNAL', status: 500, code: 'INTERNAL', detail: 'down' },
      { status: 500, statusText: 'Server Error' },
    );
    await loading;

    expect(store.error()?.userMessage).toBe('down');
    expect(store.summary()).toBeNull();
    expect(store.loading()).toBe(false);
  });

  it('clears the previous summary when another week is loaded', async () => {
    await loadWeek();
    const next = store.load('2026-03-16');
    expect(store.summary()).toBeNull();
    expectWeek().flush(summary(30, '2026-03-16'));
    await next;
    expect(store.summary()?.weekStart).toBe('2026-03-16');
  });

  it('drops the response of a superseded load', async () => {
    const first = store.load(WEEK);
    const firstReq = expectWeek();
    const second = store.load('2026-03-16');
    const secondReq = expectWeek();
    secondReq.flush(summary(30, '2026-03-16'));
    await second;
    firstReq.flush(summary(999));
    await first;
    expect(store.summary()?.weekStart).toBe('2026-03-16');
  });

  describe('debounced refetch', () => {
    it('refetches once, 300 ms after the last in-week entry event', async () => {
      await loadWeek(60);
      events$.next({ type: 'entry.created', sentAt, entry: entry('2026-03-10') });
      await vi.advanceTimersByTimeAsync(WEEK_REFRESH_DEBOUNCE_MS - 100);
      events$.next({ type: 'entry.updated', sentAt, entry: entry('2026-03-11') });
      await vi.advanceTimersByTimeAsync(WEEK_REFRESH_DEBOUNCE_MS - 1);
      expect(weekReqs()).toHaveLength(0);

      await vi.advanceTimersByTimeAsync(1);
      const req = expectWeek();
      req.flush(summary(120));
      await vi.waitFor(() => expect(store.summary()?.totalMinutes).toBe(120));
    });

    it('covers the first and last day of the week', async () => {
      await loadWeek();
      events$.next({ type: 'entry.created', sentAt, entry: entry('2026-03-09') });
      await vi.advanceTimersByTimeAsync(WEEK_REFRESH_DEBOUNCE_MS);
      expectWeek().flush(summary(60));
      await vi.advanceTimersByTimeAsync(0);

      events$.next({ type: 'entry.created', sentAt, entry: entry('2026-03-15') });
      await vi.advanceTimersByTimeAsync(WEEK_REFRESH_DEBOUNCE_MS);
      expectWeek().flush(summary(60));
      await vi.advanceTimersByTimeAsync(0);
    });

    it.each(['2026-03-08', '2026-03-16'])(
      'ignores entry events on %s (outside the week)',
      async (date) => {
        await loadWeek();
        events$.next({ type: 'entry.created', sentAt, entry: entry(date) });
        await vi.advanceTimersByTimeAsync(WEEK_REFRESH_DEBOUNCE_MS * 3);
        expect(weekReqs()).toHaveLength(0);
      },
    );

    it.each(['2026-03-08', '2026-03-16'])(
      'refetches on entry.updated dated %s (outside the week) because the entry may have moved away',
      async (date) => {
        await loadWeek(60);
        events$.next({ type: 'entry.updated', sentAt, entry: entry(date) });
        await vi.advanceTimersByTimeAsync(WEEK_REFRESH_DEBOUNCE_MS - 1);
        expect(weekReqs()).toHaveLength(0);

        await vi.advanceTimersByTimeAsync(1);
        expectWeek().flush(summary(0));
        await vi.waitFor(() => expect(store.summary()?.totalMinutes).toBe(0));
      },
    );

    it('does not refetch on entry.created outside the week even after an in-week-irrelevant burst', async () => {
      await loadWeek();
      events$.next({ type: 'entry.created', sentAt, entry: entry('2026-03-08') });
      events$.next({ type: 'entry.created', sentAt, entry: entry('2026-03-16') });
      await vi.advanceTimersByTimeAsync(WEEK_REFRESH_DEBOUNCE_MS * 3);
      expect(weekReqs()).toHaveLength(0);
    });

    it('refetches on entry.deleted because only the id is known', async () => {
      await loadWeek();
      events$.next({ type: 'entry.deleted', sentAt, id: 'e1' });
      await vi.advanceTimersByTimeAsync(WEEK_REFRESH_DEBOUNCE_MS);
      expectWeek().flush(summary(0));
      await vi.waitFor(() => expect(store.summary()?.totalMinutes).toBe(0));
    });

    it('refetches when the timer goes idle but not while it runs', async () => {
      await loadWeek();
      events$.next({ type: 'timer.updated', sentAt, timer: { running: true } });
      await vi.advanceTimersByTimeAsync(WEEK_REFRESH_DEBOUNCE_MS * 2);
      expect(weekReqs()).toHaveLength(0);

      events$.next({ type: 'timer.updated', sentAt, timer: { running: false } });
      await vi.advanceTimersByTimeAsync(WEEK_REFRESH_DEBOUNCE_MS);
      expectWeek().flush(summary(60));
      await vi.advanceTimersByTimeAsync(0);
    });

    it('ignores project events', async () => {
      await loadWeek();
      events$.next({ type: 'project.deleted', sentAt, id: 'p1' });
      await vi.advanceTimersByTimeAsync(WEEK_REFRESH_DEBOUNCE_MS * 2);
      expect(weekReqs()).toHaveLength(0);
    });

    it('does nothing before any week was loaded', async () => {
      events$.next({ type: 'entry.created', sentAt, entry: entry('2026-03-10') });
      resync$.next();
      await vi.advanceTimersByTimeAsync(WEEK_REFRESH_DEBOUNCE_MS * 2);
      expect(weekReqs()).toHaveLength(0);
    });

    it('refetches after a resync', async () => {
      await loadWeek(60);
      resync$.next();
      await vi.advanceTimersByTimeAsync(WEEK_REFRESH_DEBOUNCE_MS);
      expectWeek().flush(summary(75));
      await vi.waitFor(() => expect(store.summary()?.totalMinutes).toBe(75));
    });

    it('reset cancels a pending refetch', async () => {
      await loadWeek();
      events$.next({ type: 'entry.deleted', sentAt, id: 'e1' });
      store.reset();
      await vi.advanceTimersByTimeAsync(WEEK_REFRESH_DEBOUNCE_MS * 2);
      expect(weekReqs()).toHaveLength(0);
      expect(store.weekStart()).toBeNull();
      expect(store.summary()).toBeNull();
    });
  });
});
