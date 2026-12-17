import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { ApiError } from '../core/api/api-error';
import { Project, provideApiConfiguration } from '../core/api/generated';
import { StintEvent } from '../core/realtime/events';
import { RealtimeService } from '../core/realtime/realtime.service';
import { ProjectsStore } from './projects.store';

const project = (id: string, name: string, extra: Partial<Project> = {}): Project => ({
  id,
  name,
  color: '#112233',
  archived: false,
  createdAt: '2026-01-01T00:00:00Z',
  ...extra,
});

const problem = (code: string, status: number, detail?: string) => ({
  type: 'about:blank',
  title: code,
  status,
  code,
  detail,
});

describe('ProjectsStore', () => {
  let store: ProjectsStore;
  let http: HttpTestingController;
  let events$: Subject<StintEvent>;
  let resync$: Subject<void>;

  beforeEach(() => {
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
    store = TestBed.inject(ProjectsStore);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const expectReq = (method: string, url: string) =>
    http.expectOne((r) => r.method === method && r.url === url);

  async function seed(...items: Project[]): Promise<void> {
    const loading = store.load();
    expectReq('GET', '/api/v1/projects').flush(items);
    await loading;
  }

  it('starts empty and not loaded', () => {
    expect(store.items()).toEqual([]);
    expect(store.loaded()).toBe(false);
    expect(store.error()).toBeNull();
  });

  it('load fetches including archived, sorts by name and marks loaded', async () => {
    const loading = store.load();
    expect(store.loading()).toBe(true);
    const req = expectReq('GET', '/api/v1/projects');
    expect(req.request.params.get('includeArchived')).toBe('true');
    req.flush([
      project('2', 'beta'),
      project('1', 'Alpha'),
      project('3', 'Zulu', { archived: true }),
    ]);
    await loading;

    expect(store.loading()).toBe(false);
    expect(store.loaded()).toBe(true);
    expect(store.items().map((p) => p.name)).toEqual(['Alpha', 'beta', 'Zulu']);
    expect(store.active().map((p) => p.name)).toEqual(['Alpha', 'beta']);
    expect(store.get('3')?.archived).toBe(true);
    expect(store.get('nope')).toBeUndefined();
  });

  it('load failure sets the error and keeps loaded false', async () => {
    const loading = store.load();
    expectReq('GET', '/api/v1/projects').flush(problem('INTERNAL', 500, 'boom'), {
      status: 500,
      statusText: 'Server Error',
    });
    await loading;

    expect(store.loading()).toBe(false);
    expect(store.loaded()).toBe(false);
    expect(store.error()?.code).toBe('INTERNAL');
    expect(store.error()?.userMessage).toBe('boom');
  });

  it('a later successful load clears the error', async () => {
    const failing = store.load();
    expectReq('GET', '/api/v1/projects').flush(null, { status: 0, statusText: 'x' });
    await failing;
    expect(store.error()?.code).toBe('NETWORK');

    await seed(project('1', 'A'));
    expect(store.error()).toBeNull();
    expect(store.loaded()).toBe(true);
  });

  it('create posts the body and inserts the project in order', async () => {
    await seed(project('1', 'Alpha'), project('3', 'Gamma'));
    const creating = store.create({ name: 'Beta', color: '#abcdef' });
    const req = expectReq('POST', '/api/v1/projects');
    expect(req.request.body).toEqual({ name: 'Beta', color: '#abcdef' });
    req.flush(project('2', 'Beta', { color: '#abcdef' }), { status: 201, statusText: 'Created' });
    const created = await creating;

    expect(created.id).toBe('2');
    expect(store.items().map((p) => p.name)).toEqual(['Alpha', 'Beta', 'Gamma']);
  });

  it('create rejects with a typed ApiError and leaves the list untouched', async () => {
    await seed(project('1', 'Alpha'));
    const creating = store.create({ name: 'Alpha', color: '#abcdef' });
    expectReq('POST', '/api/v1/projects').flush(problem('PROJECT_NAME_TAKEN', 409), {
      status: 409,
      statusText: 'Conflict',
    });

    const error = await creating.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe('PROJECT_NAME_TAKEN');
    expect(store.items()).toHaveLength(1);
  });

  it('update patches by id and replaces the project', async () => {
    await seed(project('1', 'Alpha'));
    const updating = store.update('1', { name: 'Omega' });
    const req = expectReq('PATCH', '/api/v1/projects/1');
    expect(req.request.body).toEqual({ name: 'Omega' });
    req.flush(project('1', 'Omega'));
    await updating;

    expect(store.items().map((p) => p.name)).toEqual(['Omega']);
  });

  it('archive sends archived=true and the project leaves the active list', async () => {
    await seed(project('1', 'Alpha'), project('2', 'Beta'));
    const archiving = store.archive('1');
    const req = expectReq('PATCH', '/api/v1/projects/1');
    expect(req.request.body).toEqual({ archived: true });
    req.flush(project('1', 'Alpha', { archived: true }));
    await archiving;

    expect(store.active().map((p) => p.id)).toEqual(['2']);
    expect(store.items()).toHaveLength(2);
  });

  it('archive(id, false) restores the project', async () => {
    await seed(project('1', 'Alpha', { archived: true }));
    const restoring = store.archive('1', false);
    const req = expectReq('PATCH', '/api/v1/projects/1');
    expect(req.request.body).toEqual({ archived: false });
    req.flush(project('1', 'Alpha'));
    await restoring;

    expect(store.active()).toHaveLength(1);
  });

  it('remove deletes on the server and locally', async () => {
    await seed(project('1', 'Alpha'), project('2', 'Beta'));
    const removing = store.remove('1');
    expectReq('DELETE', '/api/v1/projects/1').flush(null, {
      status: 204,
      statusText: 'No Content',
    });
    await removing;

    expect(store.items().map((p) => p.id)).toEqual(['2']);
  });

  it('remove keeps the project and rejects on PROJECT_HAS_ENTRIES', async () => {
    await seed(project('1', 'Alpha'));
    const removing = store.remove('1');
    expectReq('DELETE', '/api/v1/projects/1').flush(problem('PROJECT_HAS_ENTRIES', 409), {
      status: 409,
      statusText: 'Conflict',
    });

    await expect(removing).rejects.toMatchObject({ code: 'PROJECT_HAS_ENTRIES' });
    expect(store.items()).toHaveLength(1);
  });

  describe('realtime', () => {
    const sentAt = '2026-01-01T00:00:00Z';

    it('project.upserted inserts and replaces', async () => {
      await seed(project('1', 'Alpha'));
      events$.next({ type: 'project.upserted', sentAt, project: project('2', 'Beta') });
      expect(store.items().map((p) => p.name)).toEqual(['Alpha', 'Beta']);

      events$.next({ type: 'project.upserted', sentAt, project: project('2', 'Aardvark') });
      expect(store.items().map((p) => p.name)).toEqual(['Aardvark', 'Alpha']);
    });

    it('project.deleted removes the project', async () => {
      await seed(project('1', 'Alpha'), project('2', 'Beta'));
      events$.next({ type: 'project.deleted', sentAt, id: '1' });
      expect(store.items().map((p) => p.id)).toEqual(['2']);
    });

    it('ignores unrelated events', async () => {
      await seed(project('1', 'Alpha'));
      events$.next({ type: 'entry.deleted', sentAt, id: 'e1' });
      expect(store.items()).toHaveLength(1);
    });

    it('resync reloads the list', async () => {
      await seed(project('1', 'Alpha'));
      resync$.next();
      expectReq('GET', '/api/v1/projects').flush([project('1', 'Alpha'), project('9', 'New')]);
      await vi.waitFor(() => expect(store.items().map((p) => p.name)).toEqual(['Alpha', 'New']));
    });
  });

  describe('load racing with mutations and newer loads', () => {
    /** The retry is issued after a microtask hop, so poll until it shows up. */
    async function nextListReq() {
      let found: TestRequest | undefined;
      await vi.waitFor(() => {
        const open = http.match((r) => r.method === 'GET' && r.url === '/api/v1/projects');
        expect(open).toHaveLength(1);
        found = open[0];
      });
      return found!;
    }

    it('refetches when a create lands while the list request is in flight', async () => {
      const loading = store.load();
      const first = expectReq('GET', '/api/v1/projects');

      const creating = store.create({ name: 'Fresh', color: '#abcdef' });
      expectReq('POST', '/api/v1/projects').flush(project('9', 'Fresh'), {
        status: 201,
        statusText: 'Created',
      });
      await creating;

      // This list response predates the create; the store must fetch again instead of using it.
      first.flush([project('1', 'Alpha')]);
      const second = await nextListReq();
      second.flush([project('1', 'Alpha'), project('9', 'Fresh')]);
      await loading;

      expect(store.items().map((p) => p.name)).toEqual(['Alpha', 'Fresh']);
      expect(store.loaded()).toBe(true);
      expect(store.loading()).toBe(false);
    });

    it('refetches when a realtime upsert lands while the list request is in flight', async () => {
      const loading = store.load();
      const first = expectReq('GET', '/api/v1/projects');

      events$.next({
        type: 'project.upserted',
        sentAt: '2026-01-01T00:00:00Z',
        project: project('9', 'Fresh'),
      });
      first.flush([project('1', 'Alpha')]);
      (await nextListReq()).flush([project('1', 'Alpha'), project('9', 'Fresh')]);
      await loading;

      expect(store.items().map((p) => p.name)).toEqual(['Alpha', 'Fresh']);
    });

    it('does not refetch when nothing changed while the list request was in flight', async () => {
      const loading = store.load();
      expectReq('GET', '/api/v1/projects').flush([project('1', 'Alpha')]);
      await loading;
      http.expectNone('/api/v1/projects');
      expect(store.items().map((p) => p.name)).toEqual(['Alpha']);
    });

    it('gives up refetching after a bounded number of attempts and uses the last response', async () => {
      const loading = store.load();
      let req = expectReq('GET', '/api/v1/projects');
      for (let i = 0; i < 2; i++) {
        store.upsert(project(`m${i}`, `Mutation ${i}`)); // mutate during every in-flight request
        req.flush([project('1', 'Alpha')]);
        req = await nextListReq();
      }
      store.upsert(project('m2', 'Mutation 2'));
      req.flush([project('1', 'Alpha')]);
      await loading;

      http.expectNone('/api/v1/projects');
      expect(store.items().map((p) => p.name)).toEqual(['Alpha']);
      expect(store.loaded()).toBe(true);
    });

    it('a stale load superseded by a later load() does not overwrite state', async () => {
      const first = store.load();
      const firstReq = expectReq('GET', '/api/v1/projects');
      const second = store.load();
      const secondReq = expectReq('GET', '/api/v1/projects');

      secondReq.flush([project('2', 'Newer')]);
      await second;
      firstReq.flush([project('1', 'Stale')]);
      await first;

      expect(store.items().map((p) => p.name)).toEqual(['Newer']);
      expect(store.loading()).toBe(false);
      expect(store.error()).toBeNull();
    });

    it('a stale load failure superseded by a later load() does not set the error', async () => {
      const first = store.load();
      const firstReq = expectReq('GET', '/api/v1/projects');
      const second = store.load();
      expectReq('GET', '/api/v1/projects').flush([project('2', 'Newer')]);
      await second;
      firstReq.flush(null, { status: 0, statusText: 'x' });
      await first;

      expect(store.error()).toBeNull();
      expect(store.items().map((p) => p.name)).toEqual(['Newer']);
    });

    it('a load superseded by reset() does not repopulate the store', async () => {
      const loading = store.load();
      const req = expectReq('GET', '/api/v1/projects');
      store.reset();
      req.flush([project('1', 'Stale')]);
      await loading;

      expect(store.items()).toEqual([]);
      expect(store.loaded()).toBe(false);
    });
  });

  it('reset clears the state', async () => {
    await seed(project('1', 'Alpha'));
    store.reset();
    expect(store.items()).toEqual([]);
    expect(store.loaded()).toBe(false);
  });
});
