import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { Project, TimeEntry, TimerState, provideApiConfiguration } from '../../core/api/generated';
import { StintEvent } from '../../core/realtime/events';
import { RealtimeService } from '../../core/realtime/realtime.service';
import { EntriesStore } from '../../stores/entries.store';
import { ProjectsStore } from '../../stores/projects.store';
import { ToastService } from '../../shared/ui/toast.service';
import { Announcer } from '../../shared/ui/announcer.service';
import { TimerStore } from '../../stores/timer.store';
import { TimerDockComponent } from './timer-dock.component';

const T0 = Date.parse('2026-03-10T12:00:00Z');

const project = (id: string, name: string, archived = false): Project => ({
  id,
  name,
  color: '#336699',
  archived,
  createdAt: '2026-01-01T00:00:00Z',
});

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

const running = (extra: Partial<TimerState> = {}): TimerState => ({
  running: true,
  projectId: 'p1',
  note: 'work',
  startedAt: new Date(T0 - 65_000).toISOString(),
  serverTime: new Date(T0).toISOString(),
  ...extra,
});

const problem = (code: string, status: number, detail?: string) => ({
  body: { type: 'about:blank', title: code, status, code, detail },
  opts: { status, statusText: code },
});

describe('TimerDockComponent', () => {
  let fixture: ComponentFixture<TimerDockComponent>;
  let http: HttpTestingController;
  let root: HTMLElement;
  let events$: Subject<StintEvent>;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(T0);
    events$ = new Subject<StintEvent>();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideApiConfiguration('/api/v1'),
        { provide: RealtimeService, useValue: { events$, resync$: new Subject<void>() } },
      ],
    });
    http = TestBed.inject(HttpTestingController);

    const loading = TestBed.inject(ProjectsStore).load();
    http
      .expectOne((r) => r.url === '/api/v1/projects')
      .flush([project('p1', 'Alpha'), project('p2', 'Beta'), project('p3', 'Old', true)]);
    await loading;
  });

  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
    vi.useRealTimers();
  });

  const expectReq = (method: string, url: string) =>
    http.expectOne((r) => r.method === method && r.url === url);

  async function settle(): Promise<void> {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  }

  /** Renders the dock after the timer state was loaded (as the shell does). */
  async function open(state: TimerState = { running: false }): Promise<void> {
    const loading = TestBed.inject(TimerStore).load();
    expectReq('GET', '/api/v1/timer').flush(state);
    await loading;
    fixture = TestBed.createComponent(TimerDockComponent);
    root = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    await settle();
  }

  const project$ = () => root.querySelector<HTMLSelectElement>('#dock-project')!;
  const note$ = () => root.querySelector<HTMLInputElement>('#dock-note')!;
  const button = (label: string): HTMLButtonElement =>
    Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === label,
    )!;
  const message = () => root.querySelector('.msg');
  const toasts = () => TestBed.inject(ToastService).toasts();
  const lastToast = () => toasts().at(-1);

  async function pickProject(id: string): Promise<void> {
    project$().value = id;
    project$().dispatchEvent(new Event('change'));
    await settle();
  }

  describe('idle', () => {
    it('offers only active projects and disables Start until one is chosen', async () => {
      await open();
      const labels = Array.from(project$().options).map((o) => o.textContent?.trim());
      expect(labels).toEqual(['Choose project…', 'Alpha', 'Beta']);
      expect(root.querySelector('[role="timer"]')).toBeNull();
      expect(button('Start').disabled).toBe(true);

      await pickProject('p2');
      expect(button('Start').disabled).toBe(false);
    });

    it('starts the timer with project, trimmed note and the local UTC offset', async () => {
      await open();
      await pickProject('p2');
      note$().value = '  Planning  ';
      note$().dispatchEvent(new Event('input'));
      button('Start').click();

      const req = expectReq('POST', '/api/v1/timer/start');
      expect(req.request.body).toEqual({
        projectId: 'p2',
        note: 'Planning',
        utcOffsetMinutes: -new Date(T0).getTimezoneOffset(),
      });
      req.flush(
        running({ projectId: 'p2', note: 'Planning', startedAt: new Date(T0).toISOString() }),
      );
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(root.querySelector('[role="timer"]')).not.toBeNull();
      });
      expect(root.querySelector('[role="timer"]')?.textContent).toBe('00:00:00');
      expect(button('Stop')).toBeDefined();
      expect(button('Discard')).toBeDefined();
      expect(project$().value).toBe('p2');
    });

    it('omits an empty note', async () => {
      await open();
      await pickProject('p1');
      button('Start').click();
      const req = expectReq('POST', '/api/v1/timer/start');
      expect(req.request.body.note).toBeUndefined();
      req.flush(running({ note: undefined }));
      await settle();
    });

    it('shows the server message when starting fails', async () => {
      await open();
      await pickProject('p1');
      button('Start').click();
      const f = problem('INTERNAL', 500, 'Cannot start');
      expectReq('POST', '/api/v1/timer/start').flush(f.body, f.opts);
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(message()?.textContent).toContain('Cannot start');
      });
      expect(message()?.classList.contains('fail')).toBe(true);
      expect(root.querySelector('[role="timer"]')).toBeNull();
    });

    it('reloads the server state when a timer is already running elsewhere', async () => {
      await open();
      await pickProject('p1');
      button('Start').click();
      const f = problem('TIMER_ALREADY_RUNNING', 409);
      expectReq('POST', '/api/v1/timer/start').flush(f.body, f.opts);
      await vi.waitFor(() => expectReq('GET', '/api/v1/timer').flush(running({ projectId: 'p2' })));
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(root.querySelector('[role="timer"]')).not.toBeNull();
      });
      expect(project$().value).toBe('p2');
    });
  });

  describe('running', () => {
    it('shows the elapsed clock and ticks every second', async () => {
      await open(running());
      const clock = () => root.querySelector('[role="timer"]')?.textContent;
      expect(clock()).toBe('00:01:05');

      await vi.advanceTimersByTimeAsync(5000);
      fixture.detectChanges();
      expect(clock()).toBe('00:01:10');
    });

    it('shows project and note of the running timer, including an archived project', async () => {
      await open(running({ projectId: 'p3', note: 'legacy' }));
      const labels = Array.from(project$().options).map((o) => o.textContent?.trim());
      expect(labels).toEqual(['Alpha', 'Beta', 'Old']);
      expect(project$().value).toBe('p3');
      expect(note$().value).toBe('legacy');
    });

    it('stops and toasts the booked time, merging the entries into the entries store', async () => {
      await open(running());
      button('Stop').click();
      const stopped = expectReq('POST', '/api/v1/timer/stop');
      stopped.flush({ timer: { running: false }, entries: [entry('e1', 600), entry('e2', 630)] });
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(lastToast()?.message).toBe('Booked 1 h to Alpha.');
      });
      expect(lastToast()?.kind).toBe('live');
      expect(message()).toBeNull();
      expect(
        TestBed.inject(EntriesStore)
          .entries()
          .map((e) => e.id),
      ).toEqual(['e1', 'e2']);
      expect(root.querySelector('[role="timer"]')).toBeNull();
      expect(button('Start')).toBeDefined();
      expect(project$().value).toBe('p1');
    });

    it('undoes a stop from the toast by deleting the booked entries', async () => {
      await open(running());
      button('Stop').click();
      expectReq('POST', '/api/v1/timer/stop').flush({
        timer: { running: false },
        entries: [entry('e1', 600), entry('e2', 630)],
      });
      await vi.waitFor(() => expect(lastToast()?.action?.label).toBe('Undo'));

      const service = TestBed.inject(ToastService);
      service.act(lastToast()!.id);
      await vi.waitFor(() => expectReq('DELETE', '/api/v1/entries/e1').flush(null));
      await vi.waitFor(() => expectReq('DELETE', '/api/v1/entries/e2').flush(null));
      await vi.waitFor(() => expect(TestBed.inject(EntriesStore).entries()).toEqual([]));
    });

    it('undoes a stop booked outside the loaded range and announces it', async () => {
      const store = TestBed.inject(EntriesStore);
      const loading = store.load({ from: '2026-03-16', to: '2026-03-22' });
      expectReq('GET', '/api/v1/entries').flush([]);
      await loading;
      const say = vi.spyOn(TestBed.inject(Announcer), 'say');
      await open(running());
      button('Stop').click();
      expectReq('POST', '/api/v1/timer/stop').flush({
        timer: { running: false },
        entries: [entry('e1', 600)],
      });
      await vi.waitFor(() => expect(lastToast()?.action?.label).toBe('Undo'));
      expect(store.entries()).toEqual([]);

      TestBed.inject(ToastService).act(lastToast()!.id);
      await vi.waitFor(() => expectReq('DELETE', '/api/v1/entries/e1').flush(null));
      await vi.waitFor(() => expect(say).toHaveBeenCalledWith('Booking undone.'));
    });

    it('reports a failed undo and does not announce it as done', async () => {
      const say = vi.spyOn(TestBed.inject(Announcer), 'say');
      await open(running());
      button('Stop').click();
      expectReq('POST', '/api/v1/timer/stop').flush({
        timer: { running: false },
        entries: [entry('e1', 600)],
      });
      await vi.waitFor(() => expect(lastToast()?.action?.label).toBe('Undo'));

      TestBed.inject(ToastService).act(lastToast()!.id);
      const f = problem('INTERNAL', 500, 'Boom');
      await vi.waitFor(() => expectReq('DELETE', '/api/v1/entries/e1').flush(f.body, f.opts));
      await vi.waitFor(() => expect(lastToast()?.kind).toBe('bad'));
      expect(say).not.toHaveBeenCalledWith('Booking undone.');
      expect(
        TestBed.inject(EntriesStore)
          .entries()
          .map((e) => e.id),
      ).toEqual(['e1']);
    });

    it('keeps focus in the dock: Stop hands it to Start', async () => {
      await open(running());
      document.body.appendChild(root);
      try {
        button('Stop').focus();
        button('Stop').click();
        expectReq('POST', '/api/v1/timer/stop').flush({
          timer: { running: false },
          entries: [entry('e1', 600)],
        });
        await vi.waitFor(() => {
          fixture.detectChanges();
          expect(document.activeElement).toBe(button('Start'));
        });
      } finally {
        root.remove();
      }
    });

    it('reports a single short entry in minutes', async () => {
      await open(running());
      button('Stop').click();
      expectReq('POST', '/api/v1/timer/stop').flush({
        timer: { running: false },
        entries: [entry('e1', 600)],
      });
      await vi.waitFor(() => expect(lastToast()?.message).toBe('Booked 30 min to Alpha.'));
    });

    it('warns when a short timer booked nothing', async () => {
      await open(running());
      button('Stop').click();
      expectReq('POST', '/api/v1/timer/stop').flush({ timer: { running: false }, entries: [] });
      await vi.waitFor(() =>
        expect(lastToast()?.message).toBe('Nothing booked: that time is already booked.'),
      );
      expect(lastToast()?.kind).toBe('warn');
    });

    it('discards the timer', async () => {
      await open(running());
      button('Discard').click();
      expectReq('DELETE', '/api/v1/timer').flush(null, { status: 204, statusText: 'No Content' });
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(lastToast()?.message).toBe('Timer discarded.');
      });
      expect(root.querySelector('[role="timer"]')).toBeNull();
    });

    it('previews the booking with the 15-minute rounding rule', async () => {
      const startedAt = new Date(T0 - 70 * 60_000);
      await open(running({ startedAt: startedAt.toISOString() }));
      const local = startedAt.getHours() * 60 + startedAt.getMinutes();
      const start = Math.floor(local / 15) * 15;
      const hhmm = (m: number) =>
        `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
      expect(root.querySelector('[data-testid="timer-booking"]')?.textContent?.trim()).toBe(
        `→ books ${hhmm(start)}–${hhmm(start + 75)} · 1 h 15`,
      );
    });

    it('disables Stop and Discard while a request is pending', async () => {
      await open(running());
      button('Stop').click();
      await settle();
      expect(button('Stop').disabled).toBe(true);
      expect(button('Discard').disabled).toBe(true);
      expectReq('POST', '/api/v1/timer/stop').flush({ timer: { running: false }, entries: [] });
      await settle();
    });

    it('shows a failure of stop and reloads when the timer is not running', async () => {
      await open(running());
      button('Stop').click();
      const f = problem('TIMER_NOT_RUNNING', 409, 'No timer is running');
      expectReq('POST', '/api/v1/timer/stop').flush(f.body, f.opts);
      await vi.waitFor(() => expectReq('GET', '/api/v1/timer').flush({ running: false }));
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(message()?.textContent).toContain('No timer is running');
      });
      expect(message()?.classList.contains('fail')).toBe(true);
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(root.querySelector('[role="timer"]')).toBeNull();
      });
    });

    it('changes the project of the running timer', async () => {
      await open(running());
      await pickProject('p2');
      const req = expectReq('PATCH', '/api/v1/timer');
      expect(req.request.body).toEqual({ projectId: 'p2' });
      req.flush(running({ projectId: 'p2' }));
      await settle();
      expect(project$().value).toBe('p2');
    });

    it('saves the note on change', async () => {
      await open(running());
      note$().value = 'new note';
      note$().dispatchEvent(new Event('input'));
      note$().dispatchEvent(new Event('change'));
      const req = expectReq('PATCH', '/api/v1/timer');
      expect(req.request.body).toEqual({ note: 'new note' });
      req.flush(running({ note: 'new note' }));
      await settle();
      expect(note$().value).toBe('new note');
    });

    it('shows a failed update', async () => {
      await open(running());
      await pickProject('p2');
      const f = problem('INTERNAL', 500, 'Update failed');
      expectReq('PATCH', '/api/v1/timer').flush(f.body, f.opts);
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(message()?.textContent).toContain('Update failed');
      });
      // The select shows the project the timer still runs on.
      expect(project$().value).toBe('p1');
    });
  });

  describe('archived pick', () => {
    it('drops a chosen project that gets archived elsewhere', async () => {
      await open();
      await pickProject('p2');
      expect(button('Start').disabled).toBe(false);

      TestBed.inject(ProjectsStore).upsert(project('p2', 'Beta', true));
      await settle();
      expect(project$().value).toBe('');
      expect(button('Start').disabled).toBe(true);
    });
  });

  describe('toggle (keyboard t) and retry', () => {
    const toggle = () => (fixture.componentInstance as TimerDockComponent).toggle();

    it('starts on the first active project when none is chosen, then stops', async () => {
      await open();
      const starting = toggle();
      const req = expectReq('POST', '/api/v1/timer/start');
      expect(req.request.body.projectId).toBe('p1');
      req.flush(running());
      await starting;
      await settle();
      expect(root.querySelector('[role="timer"]')).not.toBeNull();

      const stopping = toggle();
      expectReq('POST', '/api/v1/timer/stop').flush({ timer: { running: false }, entries: [] });
      await stopping;
      await settle();
      expect(root.querySelector('[role="timer"]')).toBeNull();
    });

    it('starts on the chosen project', async () => {
      await open();
      await pickProject('p2');
      void toggle();
      const req = expectReq('POST', '/api/v1/timer/start');
      expect(req.request.body.projectId).toBe('p2');
      req.flush(running({ projectId: 'p2' }));
      await settle();
    });

    it('warns instead of starting when there is no active project', async () => {
      TestBed.inject(ProjectsStore).reset();
      await open();
      await toggle();
      expect(lastToast()?.message).toBe('Create a project before starting the timer.');
      http.expectNone('/api/v1/timer/start');
    });

    it('retries a failed start from the inline error', async () => {
      await open();
      await pickProject('p1');
      button('Start').click();
      const f = problem('INTERNAL', 500, 'Cannot start');
      expectReq('POST', '/api/v1/timer/start').flush(f.body, f.opts);
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(button('Retry')).toBeDefined();
      });
      button('Retry').click();
      expectReq('POST', '/api/v1/timer/start').flush(running());
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(root.querySelector('[role="timer"]')).not.toBeNull();
      });
      expect(message()).toBeNull();
    });

    it('starts from the note field with Enter', async () => {
      await open();
      await pickProject('p2');
      note$().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      expectReq('POST', '/api/v1/timer/start').flush(running({ projectId: 'p2' }));
      await settle();
    });
  });

  describe('realtime', () => {
    it('switches to running when another device starts the timer', async () => {
      await open();
      expect(root.querySelector('[role="timer"]')).toBeNull();

      events$.next({
        type: 'timer.updated',
        timer: running({ startedAt: new Date(T0 - 3000).toISOString(), serverTime: undefined }),
        sentAt: new Date(T0).toISOString(),
      } as StintEvent);
      await settle();
      expect(root.querySelector('[role="timer"]')?.textContent).toBe('00:00:03');
    });

    it('switches back to idle when the timer is stopped elsewhere', async () => {
      await open(running());
      events$.next({
        type: 'timer.updated',
        timer: { running: false },
        sentAt: new Date(T0).toISOString(),
      } as StintEvent);
      await settle();
      expect(root.querySelector('[role="timer"]')).toBeNull();
      expect(button('Start')).toBeDefined();
    });
  });
});
