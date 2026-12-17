import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { Project, provideApiConfiguration } from '../../core/api/generated';
import { RealtimeService } from '../../core/realtime/realtime.service';
import { ProjectsStore } from '../../stores/projects.store';
import { ProjectsPage } from './projects.page';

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
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const req = (method: string, url: string) =>
    http.expectOne((r) => r.method === method && r.url === url);

  async function settle(): Promise<void> {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  }

  /** Loads the store (as the shell does) and renders the page. */
  async function open(...projects: Project[]): Promise<void> {
    const loading = TestBed.inject(ProjectsStore).load();
    req('GET', '/api/v1/projects').flush(projects);
    await loading;
    fixture = TestBed.createComponent(ProjectsPage);
    root = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    await settle();
  }

  const button = (label: string, scope: ParentNode = root): HTMLButtonElement =>
    Array.from(scope.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === label,
    )!;
  const rows = (): HTMLElement[] => Array.from(root.querySelectorAll<HTMLElement>('.plist li'));
  const rowNames = (): string[] =>
    rows().map((r) => r.querySelector('strong')?.textContent?.trim() ?? '');

  function type(id: string, value: string): void {
    const el = root.querySelector<HTMLInputElement>(`#${id}`)!;
    el.value = value;
    el.dispatchEvent(new Event('input'));
  }

  it('shows the empty state when there are no projects', async () => {
    await open();
    expect(root.querySelector('[data-testid="projects-empty"]')?.textContent).toContain(
      'No active projects yet',
    );
    expect(rows()).toHaveLength(0);
  });

  it('lists active projects with client names and hides archived ones by default', async () => {
    await open(
      project('1', 'Alpha', { clientName: 'ACME' }),
      project('2', 'Beta', { archived: true }),
    );
    expect(rowNames()).toEqual(['Alpha']);
    expect(rows()[0].textContent).toContain('ACME');
    expect(root.querySelector('[data-testid="projects-empty"]')).toBeNull();
  });

  it('the archived toggle reveals archived projects', async () => {
    await open(project('1', 'Alpha'), project('2', 'Beta', { archived: true }));
    const toggle = root.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change'));
    await settle();

    expect(rowNames()).toEqual(['Alpha', 'Beta']);
    expect(rows()[1].textContent).toContain('(archived)');
    expect(button('Restore', rows()[1])).toBeDefined();
    expect(button('Archive', rows()[0])).toBeDefined();
  });

  it('shows the plain empty message when everything is archived and archived are shown', async () => {
    await open();
    const toggle = root.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change'));
    await settle();
    expect(root.querySelector('[data-testid="projects-empty"]')?.textContent).toContain(
      'No projects yet.',
    );
  });

  it('shows a retryable error when loading failed', async () => {
    const loading = TestBed.inject(ProjectsStore).load();
    const f = problem('INTERNAL', 500, 'offline');
    req('GET', '/api/v1/projects').flush(f.body, f.opts);
    await loading;
    fixture = TestBed.createComponent(ProjectsPage);
    root = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();

    expect(root.querySelector('.alert.error')?.textContent).toContain(
      'Could not load projects: offline',
    );
    button('Retry').click();
    req('GET', '/api/v1/projects').flush([project('1', 'Alpha')]);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(rowNames()).toEqual(['Alpha']);
    });
    expect(root.querySelector('.alert.error')).toBeNull();
  });

  describe('create', () => {
    it('does not send an empty name', async () => {
      await open();
      button('Add project').click();
      await settle();
      expect(root.querySelector('.field-error')?.textContent).toBe('Enter a name.');
      http.expectNone('/api/v1/projects');
    });

    it('posts name, client and colour, lists the new project and resets the form', async () => {
      await open(project('1', 'Alpha'));
      type('p-name', '  Gamma ');
      type('p-client', 'Initech');
      button('Add project').click();

      const post = req('POST', '/api/v1/projects');
      expect(post.request.body).toEqual({
        name: 'Gamma',
        color: '#3b82f6',
        clientName: 'Initech',
      });
      post.flush(project('2', 'Gamma', { clientName: 'Initech', color: '#3b82f6' }), {
        status: 201,
        statusText: 'Created',
      });
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(rowNames()).toEqual(['Alpha', 'Gamma']);
      });
      expect(root.querySelector<HTMLInputElement>('#p-name')!.value).toBe('');
    });

    it('omits the client when it is blank', async () => {
      await open();
      type('p-name', 'Solo');
      button('Add project').click();
      const post = req('POST', '/api/v1/projects');
      expect(post.request.body).toEqual({ name: 'Solo', color: '#3b82f6' });
      post.flush(project('1', 'Solo'), { status: 201, statusText: 'Created' });
      await settle();
    });

    it('shows PROJECT_NAME_TAKEN on the name field', async () => {
      await open(project('1', 'Alpha'));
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
      await open(project('1', 'Alpha', { clientName: 'ACME' }));
      button('Edit').click();
      await settle();
      expect(root.querySelector('h2')?.textContent).toBe('Edit project');
      expect(root.querySelector<HTMLInputElement>('#p-name')!.value).toBe('Alpha');
      expect(root.querySelector<HTMLInputElement>('#p-client')!.value).toBe('ACME');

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
      expect(root.querySelector('h2')?.textContent).toBe('New project');
    });

    it('cancel returns to the create form', async () => {
      await open(project('1', 'Alpha'));
      button('Edit').click();
      await settle();
      button('Cancel').click();
      await settle();
      expect(root.querySelector('h2')?.textContent).toBe('New project');
      expect(root.querySelector<HTMLInputElement>('#p-name')!.value).toBe('');
    });
  });

  describe('archive', () => {
    it('archiving removes the project from the active list', async () => {
      await open(project('1', 'Alpha'), project('2', 'Beta'));
      button('Archive', rows()[0]).click();
      const patch = req('PATCH', '/api/v1/projects/1');
      expect(patch.request.body).toEqual({ archived: true });
      patch.flush(project('1', 'Alpha', { archived: true }));
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(rowNames()).toEqual(['Beta']);
      });
    });

    it('restoring sends archived=false', async () => {
      await open(project('1', 'Alpha', { archived: true }));
      const toggle = root.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
      toggle.checked = true;
      toggle.dispatchEvent(new Event('change'));
      await settle();

      button('Restore').click();
      const patch = req('PATCH', '/api/v1/projects/1');
      expect(patch.request.body).toEqual({ archived: false });
      patch.flush(project('1', 'Alpha'));
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(button('Archive', rows()[0])).toBeDefined();
      });
    });

    it('shows the server message when archiving fails', async () => {
      await open(project('1', 'Alpha'));
      button('Archive').click();
      const f = problem('INTERNAL', 500, 'cannot archive');
      req('PATCH', '/api/v1/projects/1').flush(f.body, f.opts);
      await settle();
      expect(root.querySelector('.alert.error')?.textContent).toContain('cannot archive');
      expect(rowNames()).toEqual(['Alpha']);
    });
  });

  describe('delete', () => {
    it('removes a project without entries', async () => {
      await open(project('1', 'Alpha'), project('2', 'Beta'));
      button('Delete', rows()[0]).click();
      req('DELETE', '/api/v1/projects/1').flush(null, { status: 204, statusText: 'No Content' });
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(rowNames()).toEqual(['Beta']);
      });
    });

    it('suggests archiving when the project has entries (PROJECT_HAS_ENTRIES)', async () => {
      await open(project('1', 'Alpha'));
      button('Delete').click();
      const f = problem('PROJECT_HAS_ENTRIES', 409);
      req('DELETE', '/api/v1/projects/1').flush(f.body, f.opts);
      await settle();

      const hint = root.querySelector('.alert.info');
      expect(hint?.textContent).toContain('“Alpha” has booked time and cannot be deleted');
      expect(hint?.textContent).toContain('Archive it instead');
      expect(root.querySelector('.alert.error')).toBeNull();
      expect(rowNames()).toEqual(['Alpha']);
    });

    it('shows other failures as an error alert', async () => {
      await open(project('1', 'Alpha'));
      button('Delete').click();
      const f = problem('INTERNAL', 500, 'broken');
      req('DELETE', '/api/v1/projects/1').flush(f.body, f.opts);
      await settle();
      expect(root.querySelector('.alert.error')?.textContent).toContain('broken');
      expect(root.querySelector('.alert.info')).toBeNull();
    });
  });
});
