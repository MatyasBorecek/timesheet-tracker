import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { Project, TimeEntry, TimerState, provideApiConfiguration } from '../../core/api/generated';
import { StintEvent } from '../../core/realtime/events';
import { RealtimeService } from '../../core/realtime/realtime.service';
import { ProjectsStore } from '../../stores/projects.store';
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

    it('stops and reports the number of booked entries, merging them into the entries store', async () => {
      await open(running());
      button('Stop').click();
      const stopped = expectReq('POST', '/api/v1/timer/stop');
      stopped.flush({ timer: { running: false }, entries: [entry('e1', 600), entry('e2', 630)] });
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(message()?.textContent).toBe('Booked 2 entries.');
      });
      expect(message()?.classList.contains('fail')).toBe(false);
      expect(root.querySelector('[role="timer"]')).toBeNull();
      expect(button('Start')).toBeDefined();
    });

    it('uses the singular for one booked entry', async () => {
      await open(running());
      button('Stop').click();
      expectReq('POST', '/api/v1/timer/stop').flush({
        timer: { running: false },
        entries: [entry('e1', 600)],
      });
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(message()?.textContent).toBe('Booked 1 entry.');
      });
    });

    it('explains when a short timer booked nothing', async () => {
      await open(running());
      button('Stop').click();
      expectReq('POST', '/api/v1/timer/stop').flush({ timer: { running: false }, entries: [] });
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(message()?.textContent).toBe('Nothing booked: that time is already booked.');
      });
    });

    it('discards the timer', async () => {
      await open(running());
      button('Discard').click();
      expectReq('DELETE', '/api/v1/timer').flush(null, { status: 204, statusText: 'No Content' });
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(message()?.textContent).toBe('Timer discarded.');
      });
      expect(root.querySelector('[role="timer"]')).toBeNull();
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
