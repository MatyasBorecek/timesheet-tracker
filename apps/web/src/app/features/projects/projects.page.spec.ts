import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { Project, WeekSummary, provideApiConfiguration } from '../../core/api/generated';
import { RealtimeService } from '../../core/realtime/realtime.service';
import { NOW } from '../../core/time/now';
import { PROJECT_PALETTE } from '../../shared/project-color';
import { ToastService } from '../../shared/ui/toast.service';
import { ProjectsStore } from '../../stores/projects.store';
import { ProjectsPage } from './projects.page';

const WEEK = '2026-03-09';
const DAYS = ['09', '10', '11', '12', '13', '14', '15'].map((d) => `2026-03-${d}`);

const project = (id: string, name: string, extra: Partial<Project> = {}): Project => ({
  id,
  name,
  color: '#336699',
  archived: false,
  createdAt: '2026-01-01T00:00:00Z',
  ...extra,
});

const problem = (code: string, status: number, detail?: string) => ({
  body: { type: 'about:blank', title: code, status, code, detail },
  opts: { status, statusText: code },
});

/** Week summary with per-day minutes for one project (`p1`). */
const week = (perDay: number[] = []): WeekSummary => {
  const total = perDay.reduce((a, b) => a + b, 0);
  return {
    weekStart: WEEK,
    weekEnd: DAYS[6],
    targetMinutes: 2400,
    totalMinutes: total,
    byProject: total ? [{ projectId: 'p1', minutes: total }] : [],
    days: DAYS.map((date, i) => ({
      date,
      totalMinutes: perDay[i] ?? 0,
      byProject: perDay[i] ? [{ projectId: 'p1', minutes: perDay[i] }] : [],
    })),
  };
};

describe('ProjectsPage', () => {
  let fixture: ComponentFixture<ProjectsPage>;
  let http: HttpTestingController;
  let root: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideApiConfiguration('/api/v1'),
        {
          provide: RealtimeService,
          useValue: { events$: new Subject<never>(), resync$: new Subject<void>() },
        },
        { provide: NOW, useValue: () => Date.parse('2026-03-11T12:00:00') },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const req = (method: string, url: string) =>
    http.expectOne((r) => r.method === method && r.url === url);
  const toasts = () => TestBed.inject(ToastService).toasts();

  async function settle(): Promise<void> {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  }

  function render(summary: WeekSummary = week()): void {
    fixture = TestBed.createComponent(ProjectsPage);
    root = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    const weekReq = req('GET', '/api/v1/reports/week');
    expect(weekReq.request.params.get('weekStart')).toBe(WEEK);
    weekReq.flush(summary);
  }

  /** Loads the store (as the shell does) and renders the page. */
  async function open(projects: Project[] = [], summary?: WeekSummary): Promise<void> {
    const loading = TestBed.inject(ProjectsStore).load();
    req('GET', '/api/v1/projects').flush(projects);
    await loading;
    render(summary);
    await settle();
  }

  const button = (label: string, scope: ParentNode = root): HTMLButtonElement =>
    Array.from(scope.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === label,
    )!;
  const rows = (): HTMLElement[] => Array.from(root.querySelectorAll<HTMLElement>('.plist li'));
  const rowNames = (): string[] =>
    rows().map((r) => r.querySelector('h3')?.textContent?.trim() ?? '');
  const swatches = () =>
    Array.from(root.querySelectorAll<HTMLButtonElement>('.swatches [role="radio"]'));
  const title = () => root.querySelector('#pf-title')?.textContent?.trim();

  function type(id: string, value: string): void {
    const el = root.querySelector<HTMLInputElement>(`#${id}`)!;
    el.value = value;
    el.dispatchEvent(new Event('input'));
  }

  async function showArchived(): Promise<void> {
    const toggle = root.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change'));
    await settle();
  }

  it('shows the empty state when there are no projects', async () => {
    await open();
    const empty = root.querySelector('[data-testid="projects-empty"]');
    expect(empty?.textContent).toContain('No projects yet');
    expect(rows()).toHaveLength(0);

    button('Create project', empty!).click();
    expect(document.activeElement?.id).toBe('p-name');
  });

  it('lists active projects with client names and hides archived ones by default', async () => {
    await open([
      project('1', 'Alpha', { clientName: 'ACME' }),
      project('2', 'beta', { archived: true }),
      project('3', 'Gamma'),
    ]);
    expect(rowNames()).toEqual(['Alpha', 'Gamma']);
    expect(rows()[0].textContent).toContain('ACME');
    expect(rows()[1].textContent).toContain('No client');
    expect(rows()[0].querySelector('.sw')?.textContent).toBe('A');
    expect(root.querySelector('[data-testid="projects-empty"]')).toBeNull();
  });

  it('card actions are named plainly and described by the project name', async () => {
    await open([project('1', 'Alpha')]);
    const edit = button('Edit', rows()[0]);
    expect(edit.getAttribute('aria-describedby')).toBe('pc-1');
    expect(root.querySelector('#pc-1')?.textContent).toBe('Alpha');
    expect(button('Archive', rows()[0]).getAttribute('aria-describedby')).toBe('pc-1');
    expect(button('Delete', rows()[0]).getAttribute('aria-describedby')).toBe('pc-1');
  });

  it('shows hours booked this week and a seven-day spark per project', async () => {
    await open([project('p1', 'Alpha'), project('p2', 'Beta')], week([60, 0, 30]));
    expect(rows()[0].querySelector('.stat .display')?.textContent).toBe('1:30');
    expect(rows()[1].querySelector('.stat .display')?.textContent).toBe('0:00');
    const bars = Array.from(rows()[0].querySelectorAll<HTMLElement>('.spark i'));
    expect(bars.map((b) => b.style.height)).toEqual(['100%', '0%', '50%', '0%', '0%', '0%', '0%']);
  });

  it('shows a placeholder when the week could not be loaded', async () => {
    const loading = TestBed.inject(ProjectsStore).load();
    req('GET', '/api/v1/projects').flush([project('p1', 'Alpha')]);
    await loading;
    fixture = TestBed.createComponent(ProjectsPage);
    root = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    const f = problem('INTERNAL', 500);
    req('GET', '/api/v1/reports/week').flush(f.body, f.opts);
    await settle();
    expect(rows()[0].querySelector('.stat .display')?.textContent).toBe('–:––');
  });

  it('the archived toggle reveals archived projects', async () => {
    await open([project('1', 'Alpha'), project('2', 'Beta', { archived: true })]);
    await showArchived();

    expect(rowNames()).toEqual(['Alpha', 'Beta']);
    expect(rows()[1].querySelector('.chip.status')?.textContent).toBe('Archived');
    expect(rows()[1].querySelector('.pcard')?.classList).toContain('arch');
    expect(button('Restore', rows()[1])).toBeDefined();
    expect(button('Archive', rows()[0])).toBeDefined();
  });

  it('says every project is archived when only archived ones exist', async () => {
    await open([project('1', 'Alpha', { archived: true })]);
    expect(root.querySelector('[data-testid="projects-empty"]')?.textContent).toContain(
      'No active projects',
    );
    await showArchived();
    expect(root.querySelector('[data-testid="projects-empty"]')).toBeNull();
    expect(rowNames()).toEqual(['Alpha']);
  });

  it('shows the first-run empty state with archived shown and nothing at all', async () => {
    await open();
    await showArchived();
    expect(root.querySelector('[data-testid="projects-empty"]')?.textContent).toContain(
      'No projects yet',
    );
  });

  it('shows a retryable error banner when loading failed', async () => {
    const loading = TestBed.inject(ProjectsStore).load();
    const f = problem('INTERNAL', 500, 'offline');
    req('GET', '/api/v1/projects').flush(f.body, f.opts);
    await loading;
    render();
    await settle();

    const banner = root.querySelector('.banner[role="alert"]');
    expect(banner?.textContent).toContain('Couldn’t load projects');
    expect(banner?.textContent).toContain('offline');
    expect(root.querySelector('[data-testid="projects-empty"]')).toBeNull();
    button('Retry').click();
    req('GET', '/api/v1/projects').flush([project('1', 'Alpha')]);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(rowNames()).toEqual(['Alpha']);
    });
    expect(root.querySelector('.banner[role="alert"]')).toBeNull();
  });

  it('shows a loading skeleton until the projects arrive', async () => {
    const loading = TestBed.inject(ProjectsStore).load();
    render();
    await settle();
    expect(root.querySelector('[role="status"]')?.textContent).toContain('Loading projects');
    expect(root.querySelector('[data-testid="projects-empty"]')).toBeNull();
    req('GET', '/api/v1/projects').flush([]);
    await loading;
    await settle();
    expect(root.querySelector('[data-testid="projects-empty"]')).not.toBeNull();
  });

  describe('colour', () => {
    it('defaults to the first palette colour no active project uses', async () => {
      await open([
        project('1', 'Alpha', { color: PROJECT_PALETTE[0] }),
        project('2', 'Beta', { color: PROJECT_PALETTE[1], archived: true }),
      ]);
      const checked = swatches().findIndex((s) => s.getAttribute('aria-checked') === 'true');
      expect(checked).toBe(1);
      expect(swatches()[1].tabIndex).toBe(0);
      expect(swatches()[0].tabIndex).toBe(-1);
    });

    it('moves the default to a free colour when the projects arrive after the page', async () => {
      render();
      await settle();
      const loading = TestBed.inject(ProjectsStore).load();
      req('GET', '/api/v1/projects').flush([project('1', 'Alpha', { color: PROJECT_PALETTE[0] })]);
      await loading;
      await settle();
      expect(root.querySelector<HTMLInputElement>('#p-hex')!.value).toBe(PROJECT_PALETTE[1]);
    });

    it('offers 12 named swatches as a radio group', async () => {
      await open();
      expect(root.querySelector('.swatches')?.getAttribute('role')).toBe('radiogroup');
      expect(swatches()).toHaveLength(12);
      expect(swatches().every((s) => s.getAttribute('aria-label'))).toBe(true);
    });

    it('arrow keys move the selection and the focus', async () => {
      await open();
      swatches()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
      await settle();
      expect(swatches()[11].getAttribute('aria-checked')).toBe('true');
      expect(document.activeElement).toBe(swatches()[11]);
      swatches()[11].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home' }));
      await settle();
      expect(swatches()[0].getAttribute('aria-checked')).toBe('true');
    });

    it('a custom hex unchecks every swatch and must be valid', async () => {
      await open();
      type('p-hex', '#12345');
      root.querySelector('#p-hex')!.dispatchEvent(new Event('blur'));
      await settle();
      expect(swatches().some((s) => s.getAttribute('aria-checked') === 'true')).toBe(false);
      expect(swatches()[0].tabIndex).toBe(0);
      expect(root.querySelector('#p-hex-err')?.textContent).toContain('#RRGGBB');

      type('p-name', 'Custom');
      button('Add project').click();
      http.expectNone('/api/v1/projects');

      type('p-hex', '#123456');
      await settle();
      expect(root.querySelector('#p-hex-err')?.textContent).toBe('');
      expect(root.querySelector<HTMLElement>('.pf-prev .chip')?.textContent).toContain('Custom');
    });
  });

  describe('create', () => {
    it('does not send an empty name', async () => {
      await open();
      button('Add project').click();
      await settle();
      expect(root.querySelector('.field-error')?.textContent).toBe('Enter a name.');
      expect(root.querySelector('#p-name')?.getAttribute('aria-invalid')).toBe('true');
      http.expectNone('/api/v1/projects');
    });

    it('posts name, client and the picked colour, lists the project and resets the form', async () => {
      await open([project('1', 'Alpha')]);
      type('p-name', '  Gamma ');
      type('p-client', 'Initech');
      swatches()[3].click();
      button('Add project').click();

      const post = req('POST', '/api/v1/projects');
      expect(post.request.body).toEqual({
        name: 'Gamma',
        color: PROJECT_PALETTE[3],
        clientName: 'Initech',
      });
      post.flush(project('2', 'Gamma', { clientName: 'Initech', color: PROJECT_PALETTE[3] }), {
        status: 201,
        statusText: 'Created',
      });
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(rowNames()).toEqual(['Alpha', 'Gamma']);
      });
      expect(root.querySelector<HTMLInputElement>('#p-name')!.value).toBe('');
      expect(toasts().at(-1)?.message).toBe('“Gamma” created');
      // The next default skips the colour Gamma now uses.
      expect(root.querySelector<HTMLInputElement>('#p-hex')!.value).toBe(PROJECT_PALETTE[0]);
    });

    it('omits the client when it is blank', async () => {
      await open();
      type('p-name', 'Solo');
      button('Add project').click();
      const post = req('POST', '/api/v1/projects');
      expect(post.request.body).toEqual({ name: 'Solo', color: PROJECT_PALETTE[0] });
      post.flush(project('1', 'Solo'), { status: 201, statusText: 'Created' });
      await settle();
    });

    it('shows PROJECT_NAME_TAKEN on the name field', async () => {
      await open([project('1', 'Alpha')]);
      type('p-name', 'Alpha');
      button('Add project').click();
      const f = problem('PROJECT_NAME_TAKEN', 409);
      req('POST', '/api/v1/projects').flush(f.body, f.opts);
      await settle();

      expect(root.querySelector('.field-error')?.textContent).toBe(
        'A project with this name already exists.',
      );
      expect(rowNames()).toEqual(['Alpha']);
    });

    it('shows other failures as a form alert', async () => {
      await open();
      type('p-name', 'Broken');
      button('Add project').click();
      const f = problem('INTERNAL', 500, 'Database unavailable');
      req('POST', '/api/v1/projects').flush(f.body, f.opts);
      await settle();
      expect(root.querySelector('form [role="alert"]')?.textContent).toContain(
        'Database unavailable',
      );
    });
  });

  describe('edit', () => {
    it('edits a project and sends clientName null when cleared', async () => {
      await open([project('1', 'Alpha', { clientName: 'ACME' })]);
      button('Edit').click();
      await settle();
      expect(title()).toBe('Edit project');
      expect(document.activeElement?.id).toBe('p-name');
      expect(button('Edit').getAttribute('aria-pressed')).toBe('true');
      expect(rows()[0].querySelector('.pcard')?.classList).toContain('editing');
      expect(root.querySelector<HTMLInputElement>('#p-name')!.value).toBe('Alpha');
      expect(root.querySelector<HTMLInputElement>('#p-client')!.value).toBe('ACME');
      expect(root.querySelector<HTMLInputElement>('#p-hex')!.value).toBe('#336699');

      type('p-name', 'Alpha 2');
      type('p-client', '');
      button('Save').click();
      const patch = req('PATCH', '/api/v1/projects/1');
      expect(patch.request.body).toEqual({ name: 'Alpha 2', color: '#336699', clientName: null });
      patch.flush(project('1', 'Alpha 2'));
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(rowNames()).toEqual(['Alpha 2']);
      });
      expect(title()).toBe('New project');
      expect(toasts().at(-1)?.message).toBe('“Alpha 2” saved');
    });

    it('cancel returns to the create form', async () => {
      await open([project('1', 'Alpha')]);
      button('Edit').click();
      await settle();
      button('Cancel').click();
      await settle();
      expect(title()).toBe('New project');
      expect(root.querySelector<HTMLInputElement>('#p-name')!.value).toBe('');
    });

    it('"New project" leaves edit mode and focuses the name', async () => {
      await open([project('1', 'Alpha')]);
      button('Edit').click();
      await settle();
      button('New project').click();
      await settle();
      expect(title()).toBe('New project');
      expect(document.activeElement?.id).toBe('p-name');
    });
  });

  describe('archive', () => {
    it('archiving removes the project from the active list and offers undo', async () => {
      await open([project('1', 'Alpha'), project('2', 'Beta')]);
      button('Archive', rows()[0]).click();
      const patch = req('PATCH', '/api/v1/projects/1');
      expect(patch.request.body).toEqual({ archived: true });
      patch.flush(project('1', 'Alpha', { archived: true }));
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(rowNames()).toEqual(['Beta']);
      });

      const toast = toasts().at(-1)!;
      expect(toast.message).toBe('“Alpha” archived');
      expect(toast.action?.label).toBe('Undo');
      toast.action!.run();
      const undo = req('PATCH', '/api/v1/projects/1');
      expect(undo.request.body).toEqual({ archived: false });
      undo.flush(project('1', 'Alpha'));
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(rowNames()).toEqual(['Alpha', 'Beta']);
      });
    });

    it('restoring sends archived=false', async () => {
      await open([project('1', 'Alpha', { archived: true })]);
      await showArchived();

      button('Restore').click();
      const patch = req('PATCH', '/api/v1/projects/1');
      expect(patch.request.body).toEqual({ archived: false });
      patch.flush(project('1', 'Alpha'));
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(button('Archive', rows()[0])).toBeDefined();
      });
      expect(toasts().at(-1)?.message).toBe('“Alpha” restored');
    });

    it('shows the server message in an error toast when archiving fails', async () => {
      await open([project('1', 'Alpha')]);
      button('Archive').click();
      const f = problem('INTERNAL', 500, 'cannot archive');
      req('PATCH', '/api/v1/projects/1').flush(f.body, f.opts);
      await settle();
      const toast = toasts().at(-1)!;
      expect(toast.kind).toBe('bad');
      expect(toast.message).toContain('cannot archive');
      expect(rowNames()).toEqual(['Alpha']);
    });
  });

  describe('delete', () => {
    it('removes a project without entries', async () => {
      await open([project('1', 'Alpha'), project('2', 'Beta')]);
      button('Delete', rows()[0]).click();
      req('DELETE', '/api/v1/projects/1').flush(null, { status: 204, statusText: 'No Content' });
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(rowNames()).toEqual(['Beta']);
      });
      expect(toasts().at(-1)?.message).toBe('“Alpha” deleted');
    });

    it('suggests archiving when the project has entries (PROJECT_HAS_ENTRIES)', async () => {
      await open([project('1', 'Alpha')]);
      button('Delete').click();
      const f = problem('PROJECT_HAS_ENTRIES', 409);
      req('DELETE', '/api/v1/projects/1').flush(f.body, f.opts);
      await settle();

      const toast = toasts().at(-1)!;
      expect(toast.kind).toBe('warn');
      expect(toast.message).toContain('“Alpha” has booked time and cannot be deleted');
      expect(toast.message).toContain('Archive it instead');
      expect(rowNames()).toEqual(['Alpha']);

      toast.action!.run();
      const patch = req('PATCH', '/api/v1/projects/1');
      expect(patch.request.body).toEqual({ archived: true });
      patch.flush(project('1', 'Alpha', { archived: true }));
      await settle();
    });

    it('shows other failures as an error toast', async () => {
      await open([project('1', 'Alpha')]);
      button('Delete').click();
      const f = problem('INTERNAL', 500, 'broken');
      req('DELETE', '/api/v1/projects/1').flush(f.body, f.opts);
      await settle();
      const toast = toasts().at(-1)!;
      expect(toast.kind).toBe('bad');
      expect(toast.message).toContain('broken');
    });
  });
});
