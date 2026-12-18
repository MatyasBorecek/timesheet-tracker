import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { Project, TimeEntry, provideApiConfiguration } from '../../core/api/generated';
import { StintEvent } from '../../core/realtime/events';
import { RealtimeService } from '../../core/realtime/realtime.service';
import { NOW } from '../../core/time/now';
import { addDays, mondayOf } from '../../shared/dates';
import { ToastService } from '../../shared/ui/toast.service';
import { ProjectsStore } from '../../stores/projects.store';
import { DayPage } from './day.page';

const DAY = '2026-03-10';

const project = (id: string, name: string): Project => ({
  id,
  name,
  color: '#336699',
  archived: false,
  createdAt: '2026-01-01T00:00:00Z',
});

const entry = (
  id: string,
  startMinute: number,
  durationMinutes: number,
  extra: Partial<TimeEntry> = {},
): TimeEntry => ({
  id,
  date: DAY,
  startMinute,
  durationMinutes,
  projectId: 'p1',
  note: '',
  source: 'manual',
  createdAt: '2026-03-10T08:00:00Z',
  updatedAt: '2026-03-10T08:00:00Z',
  ...extra,
});

describe('DayPage', () => {
  let fixture: ComponentFixture<DayPage>;
  let http: HttpTestingController;
  let events$: Subject<StintEvent>;
  let root: HTMLElement;

  beforeEach(() => {
    events$ = new Subject<StintEvent>();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideApiConfiguration('/api/v1'),
        { provide: RealtimeService, useValue: { events$, resync$: new Subject<void>() } },
        { provide: NOW, useValue: () => Date.parse('2026-03-10T12:00:00') },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const expectReq = (method: string, url: string) =>
    http.expectOne((r) => r.method === method && r.url === url);

  async function settle(): Promise<void> {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  }

  async function loadProjects(...projects: Project[]): Promise<void> {
    const loading = TestBed.inject(ProjectsStore).load();
    expectReq('GET', '/api/v1/projects').flush(projects);
    await loading;
  }

  /** Creates the page for `date` and answers the entries request with `entries`. */
  async function open(date: string, entries: TimeEntry[] | null = []): Promise<void> {
    fixture = TestBed.createComponent(DayPage);
    root = fixture.nativeElement as HTMLElement;
    fixture.componentRef.setInput('date', date);
    fixture.detectChanges();
    if (entries) {
      const req = expectReq('GET', '/api/v1/entries');
      // The whole week is loaded: the week strip shows a total per day.
      expect(req.request.params.get('from')).toBe(mondayOf(date));
      expect(req.request.params.get('to')).toBe(addDays(mondayOf(date), 6));
      req.flush(entries);
    }
    await settle();
  }

  const grid = (): HTMLElement => root.querySelector<HTMLElement>('[role="application"].column')!;
  const entryButtons = (): HTMLButtonElement[] =>
    Array.from(root.querySelectorAll<HTMLButtonElement>('button.entry'));
  const total = (): string =>
    root.querySelector('[data-testid="day-total"]')?.textContent?.trim() ?? '';
  const toasts = (): string[] =>
    TestBed.inject(ToastService)
      .toasts()
      .map((t) => t.message);

  function press(target: HTMLElement, key: string, init: KeyboardEventInit = {}): void {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...init }));
  }

  describe('rendering', () => {
    it('renders the entries of the date with project name, time span and total', async () => {
      await loadProjects(project('p1', 'Alpha'), project('p2', 'Beta'));
      await open(DAY, [
        entry('a', 540, 60, { note: 'standup' }),
        entry('b', 660, 30, { projectId: 'p2' }),
      ]);

      const buttons = entryButtons();
      expect(buttons).toHaveLength(2);
      expect(buttons[0].textContent).toContain('Alpha');
      expect(buttons[0].textContent).toContain('09:00–10:00');
      expect(buttons[0].textContent).toContain('standup');
      expect(buttons[1].textContent).toContain('Beta');
      expect(buttons[1].textContent).toContain('11:00–11:30');
      expect(total()).toBe('1:30 h');
      expect(root.querySelector('[data-testid="day-empty"]')).toBeNull();
    });

    it('positions entries as percentages of the day column', async () => {
      await loadProjects(project('p1', 'Alpha'));
      await open(DAY, [entry('a', 720, 120)]); // 12:00-14:00

      const style = entryButtons()[0].style;
      expect(style.getPropertyValue('--s')).toBe('720');
      expect(style.getPropertyValue('--d')).toBe('120');
      expect(style.getPropertyValue('--c')).toBe('#336699');
    });

    it('shows only entries of the requested date', async () => {
      await loadProjects(project('p1', 'Alpha'));
      await open(DAY, [entry('a', 540, 60), entry('x', 540, 60, { date: '2026-03-11' })]);
      expect(entryButtons()).toHaveLength(1);
    });

    it('shows the empty state when nothing is booked', async () => {
      await loadProjects(project('p1', 'Alpha'));
      await open(DAY, []);
      expect(root.querySelector('[data-testid="day-empty"]')?.textContent).toContain(
        'Nothing booked on this day yet',
      );
      expect(entryButtons()).toHaveLength(0);
      expect(total()).toBe('0:00 h');
    });

    it('shows an invalid-date message and does not load anything', async () => {
      await open('2026-02-30', null);
      expect(root.querySelector('[data-testid="day-invalid"]')?.textContent).toContain(
        '2026-02-30',
      );
      expect(root.querySelector('[data-testid="day-empty"]')).toBeNull();
      http.expectNone('/api/v1/entries');
    });

    it('links to the previous and next day', async () => {
      await loadProjects(project('p1', 'Alpha'));
      await open(DAY);
      expect(root.querySelector('a[aria-label="Previous day"]')?.getAttribute('href')).toBe(
        '/day/2026-03-09',
      );
      expect(root.querySelector('a[aria-label="Next day"]')?.getAttribute('href')).toBe(
        '/day/2026-03-11',
      );
    });

    it('hints at creating a project when there are no active projects', async () => {
      await loadProjects();
      await open(DAY);
      const hint = root.querySelector('.noproj[role="status"]');
      expect(hint?.textContent).toContain('No projects yet');
      expect(hint?.querySelector('a')?.getAttribute('href')).toBe('/projects');
      expect(root.querySelector('#paint-project')).toBeNull();
    });

    it('lists active projects in the paint selector', async () => {
      await loadProjects(project('p1', 'Alpha'), project('p2', 'Beta'));
      await open(DAY);
      const options = Array.from(root.querySelectorAll('#paint-project option')).map((o) =>
        o.textContent?.trim(),
      );
      expect(options).toEqual(['Alpha', 'Beta']);
    });

    it('shows a retryable error when loading fails', async () => {
      await loadProjects(project('p1', 'Alpha'));
      fixture = TestBed.createComponent(DayPage);
      root = fixture.nativeElement as HTMLElement;
      fixture.componentRef.setInput('date', DAY);
      fixture.detectChanges();
      expectReq('GET', '/api/v1/entries').flush(
        {
          type: 'about:blank',
          title: 'Internal',
          status: 500,
          code: 'INTERNAL',
          detail: 'DB down',
        },
        { status: 500, statusText: 'Server Error' },
      );
      await settle();

      const alert = root.querySelector('.banner[role="alert"]');
      expect(alert?.textContent).toContain('Couldn’t load this day');
      expect(alert?.textContent).toContain('DB down');
      expect(root.querySelector('[data-testid="day-empty"]')).toBeNull();

      alert!.querySelector<HTMLButtonElement>('button')!.click();
      expectReq('GET', '/api/v1/entries').flush([entry('a', 540, 60)]);
      await settle();

      expect(root.querySelector('.banner')).toBeNull();
      expect(entryButtons()).toHaveLength(1);
    });

    it('reflects realtime changes from other devices', async () => {
      await loadProjects(project('p1', 'Alpha'));
      await open(DAY, []);
      events$.next({
        type: 'entry.created',
        sentAt: '2026-03-10T09:00:00Z',
        entry: entry('remote', 600, 45),
      });
      await settle();

      expect(entryButtons()).toHaveLength(1);
      expect(total()).toBe('0:45 h');
      expect(root.querySelector('[data-testid="day-empty"]')).toBeNull();
    });
  });

  describe('keyboard painting', () => {
    beforeEach(async () => {
      await loadProjects(project('p1', 'Alpha'), project('p2', 'Beta'));
    });

    it('Enter, ArrowDown, Enter books the highlighted range', async () => {
      await open(DAY, []);
      grid().focus();

      press(grid(), 'Enter'); // starts at the default cursor slot, 08:00
      press(grid(), 'ArrowDown');
      fixture.detectChanges();
      expect(root.querySelector('.preview')?.textContent).toContain('08:00–08:30');

      press(grid(), 'Enter');
      const req = expectReq('POST', '/api/v1/entries');
      expect(req.request.body).toEqual({
        date: DAY,
        projectId: 'p1',
        startMinute: 480,
        durationMinutes: 30,
      });
      fixture.detectChanges();
      expect(entryButtons()).toHaveLength(1); // optimistic placeholder
      expect(entryButtons()[0].classList).toContain('pending');

      req.flush(entry('new', 480, 30), { status: 201, statusText: 'Created' });
      await settle();
      expect(entryButtons()).toHaveLength(1);
      expect(entryButtons()[0].classList).not.toContain('pending');
      expect(root.querySelector('.preview')).toBeNull();
    });

    it('books a single slot with Enter, Enter', async () => {
      await open(DAY, []);
      press(grid(), 'Enter');
      press(grid(), 'Enter');
      const req = expectReq('POST', '/api/v1/entries');
      expect(req.request.body).toMatchObject({ startMinute: 480, durationMinutes: 15 });
      req.flush(entry('new', 480, 15), { status: 201, statusText: 'Created' });
      await settle();
    });

    it('ArrowUp extends the range upwards', async () => {
      await open(DAY, []);
      press(grid(), 'Enter');
      press(grid(), 'ArrowUp');
      press(grid(), 'ArrowUp');
      press(grid(), 'Enter');
      const req = expectReq('POST', '/api/v1/entries');
      expect(req.request.body).toMatchObject({ startMinute: 450, durationMinutes: 45 });
      req.flush(entry('new', 450, 45), { status: 201, statusText: 'Created' });
      await settle();
    });

    it('Shift+ArrowDown starts and extends a range', async () => {
      await open(DAY, []);
      press(grid(), 'ArrowDown', { shiftKey: true });
      press(grid(), 'ArrowDown', { shiftKey: true });
      press(grid(), 'Enter');
      const req = expectReq('POST', '/api/v1/entries');
      expect(req.request.body).toMatchObject({ startMinute: 480, durationMinutes: 45 });
      req.flush(entry('new', 480, 45), { status: 201, statusText: 'Created' });
      await settle();
    });

    it('Escape cancels the range without a request', async () => {
      await open(DAY, []);
      press(grid(), 'Enter');
      press(grid(), 'ArrowDown');
      fixture.detectChanges();
      expect(root.querySelector('.preview')).not.toBeNull();

      press(grid(), 'Escape');
      fixture.detectChanges();
      expect(root.querySelector('.preview')).toBeNull();
      http.expectNone('/api/v1/entries');
    });

    it('announces the cursor position and booked state', async () => {
      await open(DAY, [entry('a', 480, 30)]);
      const status = (): string =>
        root.querySelector('p[role="status"]')?.textContent?.trim() ?? '';
      expect(status()).toBe('08:00, Alpha 08:00–08:30');
      press(grid(), 'ArrowDown');
      press(grid(), 'ArrowDown');
      fixture.detectChanges();
      expect(status()).toBe('08:30, free');
      press(grid(), 'ArrowDown', { shiftKey: true });
      fixture.detectChanges();
      expect(status()).toBe('Selected 08:30–09:00');
    });

    it('opens the entry under the cursor instead of painting over it', async () => {
      await open(DAY, [entry('a', 480, 30)]);
      press(grid(), 'Enter'); // cursor on 08:00, which is booked
      fixture.detectChanges();
      expect(root.querySelector('.preview')).toBeNull();
      expect(root.querySelector('form[aria-label="Edit entry"]')).not.toBeNull();
      http.expectNone('/api/v1/entries');
    });

    it('picks a project with a digit key', async () => {
      await open(DAY, []);
      press(grid(), '2');
      press(grid(), 'Enter');
      press(grid(), 'Enter');
      const req = expectReq('POST', '/api/v1/entries');
      expect(req.request.body).toMatchObject({ projectId: 'p2' });
      req.flush(entry('new', 480, 15, { projectId: 'p2' }), { status: 201, statusText: 'Created' });
      await settle();
    });

    it('confirms a booking with a toast whose Undo deletes it again', async () => {
      await open(DAY, []);
      press(grid(), 'Enter');
      press(grid(), 'ArrowDown');
      press(grid(), 'Enter');
      expectReq('POST', '/api/v1/entries').flush(entry('new', 480, 30), {
        status: 201,
        statusText: 'Created',
      });
      await settle();

      const service = TestBed.inject(ToastService);
      const toast = service.toasts().at(-1)!;
      expect(toast.message).toContain('Booked Alpha 08:00–08:30');
      expect(entryButtons()[0].classList).toContain('fresh');

      service.act(toast.id);
      expectReq('DELETE', '/api/v1/entries/new').flush(null, {
        status: 204,
        statusText: 'No Content',
      });
      await settle();
      expect(entryButtons()).toHaveLength(0);
    });

    it('Shift+ArrowRight lengthens the entry under the cursor', async () => {
      await open(DAY, [entry('a', 480, 30)]);
      press(grid(), 'ArrowRight', { shiftKey: true });
      fixture.detectChanges();
      expect(entryButtons()[0].style.getPropertyValue('--d')).toBe('45'); // optimistic
      const req = expectReq('PATCH', '/api/v1/entries/a');
      expect(req.request.body).toEqual({ startMinute: 480, durationMinutes: 45 });
      req.flush(entry('a', 480, 45));
      await settle();
      expect(total()).toBe('0:45 h');
    });

    it('Alt+ArrowDown moves the entry under the cursor by one slot', async () => {
      await open(DAY, [entry('a', 480, 30)]);
      press(grid(), 'ArrowDown', { altKey: true });
      const req = expectReq('PATCH', '/api/v1/entries/a');
      expect(req.request.body).toEqual({ startMinute: 495, durationMinutes: 30 });
      req.flush(entry('a', 495, 30));
      await settle();
    });

    it('erases a range with the eraser: removes, trims and splits entries', async () => {
      // 08:00-08:30 is removed, 08:45-09:30 is trimmed to 09:00-09:30.
      await open(DAY, [entry('a', 480, 30), entry('b', 525, 45)]);
      press(grid(), '0'); // eraser
      press(grid(), 'Enter');
      press(grid(), 'ArrowDown');
      press(grid(), 'ArrowDown');
      press(grid(), 'ArrowDown');
      fixture.detectChanges();
      expect(root.querySelector('.selbox.erase')).not.toBeNull();
      press(grid(), 'Enter');

      expectReq('DELETE', '/api/v1/entries/a').flush(null, {
        status: 204,
        statusText: 'No Content',
      });
      await settle();
      const req = expectReq('PATCH', '/api/v1/entries/b');
      expect(req.request.body).toEqual({ startMinute: 540, durationMinutes: 30 });
      req.flush(entry('b', 540, 30));
      await settle();

      expect(entryButtons()).toHaveLength(1);
      expect(toasts().at(-1)).toContain('Erased 08:00–09:00');
    });

    it('stops the range before a booked slot', async () => {
      await open(DAY, [entry('a', 510, 30)]); // 08:30-09:00
      press(grid(), 'Enter');
      for (let i = 0; i < 4; i++) press(grid(), 'ArrowDown');
      press(grid(), 'Enter');
      const req = expectReq('POST', '/api/v1/entries');
      expect(req.request.body).toMatchObject({ startMinute: 480, durationMinutes: 30 });
      req.flush(entry('new', 480, 30), { status: 201, statusText: 'Created' });
      await settle();
    });

    it('uses the project chosen in the selector', async () => {
      await open(DAY, []);
      const select = root.querySelector<HTMLSelectElement>('#paint-project')!;
      select.value = 'p2';
      select.dispatchEvent(new Event('change'));
      press(grid(), 'Enter');
      press(grid(), 'Enter');
      const req = expectReq('POST', '/api/v1/entries');
      expect(req.request.body).toMatchObject({ projectId: 'p2' });
      req.flush(entry('new', 480, 15, { projectId: 'p2' }), { status: 201, statusText: 'Created' });
      await settle();
    });

    it('shows the server error and rolls the placeholder back when booking fails', async () => {
      await open(DAY, []);
      press(grid(), 'Enter');
      press(grid(), 'Enter');
      expectReq('POST', '/api/v1/entries').flush(
        {
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'ENTRY_OVERLAP',
          detail: 'Overlaps another entry.',
        },
        { status: 409, statusText: 'Conflict' },
      );
      await settle();

      expect(toasts().at(-1)).toContain('Overlaps another entry.');
      expect(entryButtons()).toHaveLength(0); // the optimistic placeholder is rolled back
    });
  });

  describe('keyboard painting without a project', () => {
    it('explains that a project is needed and sends nothing', async () => {
      await loadProjects();
      await open(DAY, []);
      press(grid(), 'Enter');
      fixture.detectChanges();

      expect(toasts()).toContain('Create or select a project before booking time.');
      expect(root.querySelector('.preview')).toBeNull();
      http.expectNone('/api/v1/entries');
    });
  });

  describe('pointer painting', () => {
    it('drags over free slots and books the range on release', async () => {
      await loadProjects(project('p1', 'Alpha'));
      await open(DAY, []);
      const column = grid();
      // 960 px tall column -> 10 px per slot
      column.getBoundingClientRect = () => new DOMRect(0, 100, 200, 960);
      const pointer = (type: string, clientY: number): void => {
        const event = new MouseEvent(type, { clientY, button: 0, bubbles: true });
        Object.defineProperty(event, 'pointerId', { value: 1 });
        column.dispatchEvent(event);
      };

      pointer('pointerdown', 100 + 36 * 10 + 1); // slot 36 = 09:00
      pointer('pointermove', 100 + 38 * 10 + 1); // slot 38
      pointer('pointerup', 100 + 38 * 10 + 1);

      const req = expectReq('POST', '/api/v1/entries');
      expect(req.request.body).toMatchObject({ startMinute: 540, durationMinutes: 45 });
      req.flush(entry('new', 540, 45), { status: 201, statusText: 'Created' });
      await settle();
    });

    it('drags the bottom handle of an entry to resize it', async () => {
      await loadProjects(project('p1', 'Alpha'));
      await open(DAY, [entry('a', 540, 30)]); // 09:00-09:30
      const column = grid();
      column.getBoundingClientRect = () => new DOMRect(0, 100, 200, 960);
      const pointer = (target: Element, type: string, clientY: number): void => {
        const event = new MouseEvent(type, { clientY, button: 0, bubbles: true });
        Object.defineProperty(event, 'pointerId', { value: 1 });
        target.dispatchEvent(event);
      };
      const handle = entryButtons()[0].querySelector('.hd.b')!;

      pointer(handle, 'pointerdown', 100 + 37 * 10 + 5);
      pointer(column, 'pointermove', 100 + 39 * 10 + 5); // slot 39 -> ends 10:00
      fixture.detectChanges();
      expect(entryButtons()[0].style.getPropertyValue('--d')).toBe('60');
      pointer(column, 'pointerup', 100 + 39 * 10 + 5);

      const req = expectReq('PATCH', '/api/v1/entries/a');
      expect(req.request.body).toEqual({ startMinute: 540, durationMinutes: 60 });
      req.flush(entry('a', 540, 60));
      await settle();
      expect(total()).toBe('1:00 h');
    });
  });

  describe('moving, rescheduling and erasing', () => {
    const conflict = {
      type: 'about:blank',
      title: 'Conflict',
      status: 409,
      code: 'ENTRY_OVERLAP',
      detail: 'Overlaps another entry.',
    };

    beforeEach(async () => {
      await loadProjects(project('p1', 'Alpha'));
    });

    function pointer(target: Element, type: string, clientY: number): void {
      const event = new MouseEvent(type, { clientY, button: 0, bubbles: true });
      Object.defineProperty(event, 'pointerId', { value: 1 });
      target.dispatchEvent(event);
    }

    it('drags an entry to a new start even when the grid had keyboard focus', async () => {
      await open(DAY, [entry('a', 540, 30)]); // 09:00-09:30
      const column = grid();
      column.getBoundingClientRect = () => new DOMRect(0, 100, 200, 960);
      column.focus();

      pointer(entryButtons()[0], 'pointerdown', 100 + 36 * 10 + 5);
      // The browser moves focus from the grid to the pressed entry button.
      entryButtons()[0].focus();
      pointer(column, 'pointermove', 100 + 40 * 10 + 5); // four slots down -> 10:00
      pointer(column, 'pointerup', 100 + 40 * 10 + 5);

      const req = expectReq('PATCH', '/api/v1/entries/a');
      expect(req.request.body).toEqual({ startMinute: 600, durationMinutes: 30 });
      req.flush(entry('a', 600, 30));
      await settle();
      expect(entryButtons()[0].style.getPropertyValue('--s')).toBe('600');
    });

    it('drops a drag when focus leaves the grid', async () => {
      await open(DAY, [entry('a', 540, 30)]);
      const column = grid();
      column.getBoundingClientRect = () => new DOMRect(0, 100, 200, 960);
      column.focus();

      pointer(entryButtons()[0].querySelector('.hd.b')!, 'pointerdown', 100 + 37 * 10 + 5);
      column.blur(); // focus goes outside the grid
      pointer(column, 'pointermove', 100 + 39 * 10 + 5);
      pointer(column, 'pointerup', 100 + 39 * 10 + 5);

      http.expectNone((r) => r.method === 'PATCH');
      expect(entryButtons()[0].style.getPropertyValue('--d')).toBe('30');
    });

    it('rolls a rejected move back to the original slot', async () => {
      await open(DAY, [entry('a', 480, 30)]);
      press(grid(), 'ArrowDown', { altKey: true });
      fixture.detectChanges();
      expectReq('PATCH', '/api/v1/entries/a').flush(conflict, {
        status: 409,
        statusText: 'Conflict',
      });
      await settle();

      expect(toasts().at(-1)).toContain('Overlaps another entry.');
      expect(entryButtons()[0].style.getPropertyValue('--s')).toBe('480');
    });

    it('puts erased entries back when a later erase step fails', async () => {
      // 08:00-08:30 is removed, then trimming 08:45-09:30 is rejected.
      await open(DAY, [entry('a', 480, 30, { note: 'kept' }), entry('b', 525, 45)]);
      press(grid(), '0');
      press(grid(), 'Enter');
      for (let i = 0; i < 3; i++) press(grid(), 'ArrowDown');
      press(grid(), 'Enter');

      expectReq('DELETE', '/api/v1/entries/a').flush(null, {
        status: 204,
        statusText: 'No Content',
      });
      await settle();
      expectReq('PATCH', '/api/v1/entries/b').flush(conflict, {
        status: 409,
        statusText: 'Conflict',
      });
      await settle();

      const restore = expectReq('POST', '/api/v1/entries');
      expect(restore.request.body).toMatchObject({
        projectId: 'p1',
        startMinute: 480,
        durationMinutes: 30,
        note: 'kept',
      });
      restore.flush(entry('a2', 480, 30, { note: 'kept' }), {
        status: 201,
        statusText: 'Created',
      });
      await settle();

      expect(toasts()).toContain('Overlaps another entry.');
      expect(toasts().some((t) => t.startsWith('Erased'))).toBe(false);
      expect(entryButtons()).toHaveLength(2);
    });

    it('does not open the editor when an entry is clicked with the eraser', async () => {
      await open(DAY, [entry('a', 540, 30)]);
      press(grid(), '0');
      fixture.detectChanges();
      entryButtons()[0].click();
      fixture.detectChanges();
      expect(root.querySelector('app-entry-editor')).toBeNull();
    });
  });

  describe('editing and removing', () => {
    beforeEach(async () => {
      await loadProjects(project('p1', 'Alpha'));
    });

    it('opens the editor when an entry is clicked and closes it on Cancel', async () => {
      await open(DAY, [entry('a', 540, 60)]);
      expect(root.querySelector('app-entry-editor')).toBeNull();

      entryButtons()[0].click();
      fixture.detectChanges();
      expect(root.querySelector('form[aria-label="Edit entry"]')).not.toBeNull();

      const cancel = Array.from(
        root.querySelectorAll<HTMLButtonElement>('app-entry-editor button'),
      ).find((b) => b.textContent?.trim() === 'Cancel')!;
      cancel.click();
      fixture.detectChanges();
      expect(root.querySelector('app-entry-editor')).toBeNull();
    });

    it('moves focus into the editor and back to the entry when it closes', async () => {
      await open(DAY, [entry('a', 540, 60)]);
      document.body.appendChild(root);
      try {
        entryButtons()[0].focus();
        entryButtons()[0].click();
        await settle();
        expect(document.activeElement?.id).toBe('ed-project');

        const cancel = Array.from(
          root.querySelectorAll<HTMLButtonElement>('app-entry-editor button'),
        ).find((b) => b.textContent?.trim() === 'Cancel')!;
        cancel.click();
        await settle();
        expect(document.activeElement).toBe(entryButtons()[0]);
      } finally {
        root.remove();
      }
    });

    it('does not open the editor for a pending (tmp-) entry', async () => {
      await open(DAY, []);
      press(grid(), 'Enter');
      press(grid(), 'Enter');
      const req = expectReq('POST', '/api/v1/entries');
      fixture.detectChanges();
      expect(entryButtons()).toHaveLength(1);
      expect(entryButtons()[0].classList).toContain('pending');

      entryButtons()[0].click();
      fixture.detectChanges();
      expect(root.querySelector('app-entry-editor')).toBeNull();

      req.flush(entry('new', 480, 15), { status: 201, statusText: 'Created' });
      await settle();
      // The click on the placeholder must not linger and pop the editor open for the real entry.
      expect(root.querySelector('app-entry-editor')).toBeNull();
      expect(entryButtons()).toHaveLength(1);
    });

    it('shows a remote update of the entry being edited', async () => {
      await open(DAY, [entry('a', 540, 60, { note: 'before' })]);
      entryButtons()[0].click();
      fixture.detectChanges();
      const note = (): HTMLInputElement => root.querySelector<HTMLInputElement>('#ed-note')!;
      expect(note().value).toBe('before');

      events$.next({
        type: 'entry.updated',
        sentAt: '2026-03-10T10:00:00Z',
        entry: entry('a', 540, 60, { note: 'after', updatedAt: '2026-03-10T10:00:00Z' }),
      });
      await settle();

      expect(root.querySelector('app-entry-editor')).not.toBeNull();
      expect(note().value).toBe('after');
    });

    it('closes the editor when the entry being edited is deleted remotely', async () => {
      await open(DAY, [entry('a', 540, 60), entry('b', 660, 30)]);
      entryButtons()[0].click();
      fixture.detectChanges();
      expect(root.querySelector('app-entry-editor')).not.toBeNull();

      events$.next({ type: 'entry.deleted', sentAt: '2026-03-10T10:00:00Z', id: 'a' });
      await settle();

      expect(root.querySelector('app-entry-editor')).toBeNull();
      expect(entryButtons()).toHaveLength(1);
    });

    it('keeps the editor open when a different entry is deleted remotely', async () => {
      await open(DAY, [entry('a', 540, 60), entry('b', 660, 30)]);
      entryButtons()[0].click();
      fixture.detectChanges();

      events$.next({ type: 'entry.deleted', sentAt: '2026-03-10T10:00:00Z', id: 'b' });
      await settle();

      expect(root.querySelector('app-entry-editor')).not.toBeNull();
    });

    it('Delete on a focused entry removes it with a DELETE request', async () => {
      await open(DAY, [entry('a', 540, 60), entry('b', 660, 30)]);

      press(entryButtons()[0], 'Delete');
      fixture.detectChanges();
      expect(entryButtons()).toHaveLength(1); // optimistic removal

      expectReq('DELETE', '/api/v1/entries/a').flush(null, {
        status: 204,
        statusText: 'No Content',
      });
      await settle();
      expect(entryButtons()).toHaveLength(1);
      expect(total()).toBe('0:30 h');
    });

    it('puts focus and the cursor on the grid where a deleted entry was', async () => {
      await open(DAY, [entry('a', 540, 60)]);
      document.body.appendChild(root);
      try {
        entryButtons()[0].focus();
        press(entryButtons()[0], 'Delete');
        expectReq('DELETE', '/api/v1/entries/a').flush(null, {
          status: 204,
          statusText: 'No Content',
        });
        await settle();
        expect(document.activeElement).toBe(grid());
        expect(root.querySelector('p[role="status"]')?.textContent?.trim()).toBe('09:00, free');
      } finally {
        root.remove();
      }
    });

    it('gives focus back to the restored entry when deleting it fails', async () => {
      await open(DAY, [entry('a', 540, 60)]);
      document.body.appendChild(root);
      try {
        entryButtons()[0].focus();
        press(entryButtons()[0], 'Delete');
        expectReq('DELETE', '/api/v1/entries/a').flush(
          { type: 'about:blank', title: 'Internal', status: 500, code: 'INTERNAL' },
          { status: 500, statusText: 'Server Error' },
        );
        await settle();
        expect(document.activeElement).toBe(entryButtons()[0]);
      } finally {
        root.remove();
      }
    });

    it('leaves focus alone when the user moved it elsewhere while deleting', async () => {
      await open(DAY, [entry('a', 540, 60)]);
      document.body.appendChild(root);
      const elsewhere = document.createElement('button');
      document.body.appendChild(elsewhere);
      try {
        entryButtons()[0].focus();
        press(entryButtons()[0], 'Delete');
        elsewhere.focus();
        expectReq('DELETE', '/api/v1/entries/a').flush(null, {
          status: 204,
          statusText: 'No Content',
        });
        await settle();
        expect(document.activeElement).toBe(elsewhere);
      } finally {
        elsewhere.remove();
        root.remove();
      }
    });

    it('shows the failure when removing is rejected by the server', async () => {
      await open(DAY, [entry('a', 540, 60)]);
      press(entryButtons()[0], 'Delete');
      expectReq('DELETE', '/api/v1/entries/a').flush(
        { type: 'about:blank', title: 'Internal', status: 500, code: 'INTERNAL', detail: 'nope' },
        { status: 500, statusText: 'Server Error' },
      );
      await settle();
      expect(toasts().at(-1)).toContain('nope');
      expect(entryButtons()).toHaveLength(1); // restored
    });

    it('closes the editor when the date changes', async () => {
      await open(DAY, [entry('a', 540, 60)]);
      entryButtons()[0].click();
      fixture.detectChanges();
      expect(root.querySelector('app-entry-editor')).not.toBeNull();

      fixture.componentRef.setInput('date', '2026-03-11');
      fixture.detectChanges();
      expectReq('GET', '/api/v1/entries').flush([]);
      await settle();
      expect(root.querySelector('app-entry-editor')).toBeNull();
    });
  });
});
