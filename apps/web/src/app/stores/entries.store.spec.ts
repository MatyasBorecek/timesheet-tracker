import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { ApiError } from '../core/api/api-error';
import { TimeEntry, provideApiConfiguration } from '../core/api/generated';
import { StintEvent } from '../core/realtime/events';
import { RealtimeService } from '../core/realtime/realtime.service';
import { NOW } from '../core/time/now';
import { EntriesStore } from './entries.store';

const DAY = '2026-03-10';
const RANGE = { from: '2026-03-09', to: '2026-03-15' };
const NOW_MS = Date.parse('2026-03-10T12:00:00Z');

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

const problem = (code: string, status: number) => ({
  type: 'about:blank',
  title: code,
  status,
  code,
});

describe('EntriesStore', () => {
  let store: EntriesStore;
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
        { provide: NOW, useValue: () => NOW_MS },
      ],
    });
    store = TestBed.inject(EntriesStore);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const expectReq = (method: string, url: string) =>
    http.expectOne((r) => r.method === method && r.url === url);

  async function seed(...items: TimeEntry[]): Promise<void> {
    const loading = store.load(RANGE);
    expectReq('GET', '/api/v1/entries').flush(items);
    await loading;
  }

  const fail = (code: string, status: number) => ({
    body: problem(code, status),
    opts: { status, statusText: code },
  });

  describe('load', () => {
    it('fetches the range and exposes entries sorted by date and start', async () => {
      const loading = store.load(RANGE);
      expect(store.loading()).toBe(true);
      const req = expectReq('GET', '/api/v1/entries');
      expect(req.request.params.get('from')).toBe(RANGE.from);
      expect(req.request.params.get('to')).toBe(RANGE.to);
      req.flush([
        entry('c', 600, 15, { date: '2026-03-11' }),
        entry('b', 600, 15),
        entry('a', 480, 30),
      ]);
      await loading;

      expect(store.loading()).toBe(false);
      expect(store.error()).toBeNull();
      expect(store.range()).toEqual(RANGE);
      expect(store.entries().map((e) => e.id)).toEqual(['a', 'b', 'c']);
    });

    it('groups entries by date', async () => {
      await seed(entry('a', 0, 15), entry('b', 0, 15, { date: '2026-03-11' }));
      expect(
        store
          .byDate()
          .get(DAY)
          ?.map((e) => e.id),
      ).toEqual(['a']);
      expect(
        store
          .byDate()
          .get('2026-03-11')
          ?.map((e) => e.id),
      ).toEqual(['b']);
      expect(store.forDate(DAY)).toHaveLength(1);
      expect(store.forDate('2030-01-01')).toEqual([]);
    });

    it('clears entries when switching to a different range', async () => {
      await seed(entry('a', 0, 15));
      const next = store.load({ from: '2026-03-16', to: '2026-03-22' });
      expect(store.entries()).toEqual([]);
      expectReq('GET', '/api/v1/entries').flush([]);
      await next;
    });

    it('keeps entries visible while reloading the same range', async () => {
      await seed(entry('a', 0, 15));
      const again = store.load(RANGE);
      expect(store.entries()).toHaveLength(1);
      expectReq('GET', '/api/v1/entries').flush([entry('a', 0, 15), entry('b', 60, 15)]);
      await again;
      expect(store.entries()).toHaveLength(2);
    });

    it('sets the error state on failure and clears it on the next success', async () => {
      const loading = store.load(RANGE);
      const f = fail('INTERNAL', 500);
      expectReq('GET', '/api/v1/entries').flush(f.body, f.opts);
      await loading;
      expect(store.error()?.code).toBe('INTERNAL');
      expect(store.loading()).toBe(false);

      const retry = store.reload();
      expectReq('GET', '/api/v1/entries').flush([]);
      await retry;
      expect(store.error()).toBeNull();
    });

    it('ignores the response of a superseded load', async () => {
      const first = store.load(RANGE);
      const firstReq = expectReq('GET', '/api/v1/entries');
      const other = { from: '2026-03-16', to: '2026-03-22' };
      const second = store.load(other);
      const secondReq = expectReq('GET', '/api/v1/entries');
      expect(secondReq.request.params.get('from')).toBe(other.from);

      secondReq.flush([entry('new', 0, 15, { date: '2026-03-16' })]);
      await second;
      firstReq.flush([entry('stale', 0, 15)]);
      await first;

      expect(store.entries().map((e) => e.id)).toEqual(['new']);
      expect(store.loading()).toBe(false);
    });

    it('ignores the error of a superseded load', async () => {
      const first = store.load(RANGE);
      const firstReq = expectReq('GET', '/api/v1/entries');
      const second = store.load(RANGE);
      const secondReq = expectReq('GET', '/api/v1/entries');
      secondReq.flush([]);
      await second;
      firstReq.flush(null, { status: 0, statusText: 'x' });
      await first;
      expect(store.error()).toBeNull();
    });

    it('reload without a range does nothing', async () => {
      await store.reload();
      http.expectNone('/api/v1/entries');
    });

    it('reset drops range and entries', async () => {
      await seed(entry('a', 0, 15));
      store.reset();
      expect(store.entries()).toEqual([]);
      expect(store.range()).toBeNull();
    });

    it('resync reloads the current range', async () => {
      await seed(entry('a', 0, 15));
      resync$.next();
      expectReq('GET', '/api/v1/entries').flush([entry('a', 0, 15), entry('z', 900, 15)]);
      await vi.waitFor(() => expect(store.entries().map((e) => e.id)).toEqual(['a', 'z']));
    });
  });

  describe('create', () => {
    const input = { date: DAY, projectId: 'p1', startMinute: 540, durationMinutes: 60 };

    it('shows a temporary entry immediately and replaces it with the server entry', async () => {
      await seed();
      const creating = store.create({ ...input, note: 'hello' });

      const temp = store.entries();
      expect(temp).toHaveLength(1);
      expect(temp[0].id).toMatch(/^tmp-/);
      expect(temp[0]).toMatchObject({
        date: DAY,
        startMinute: 540,
        durationMinutes: 60,
        note: 'hello',
      });

      const req = expectReq('POST', '/api/v1/entries');
      expect(req.request.body).toEqual({ ...input, note: 'hello' });
      req.flush(entry('srv-1', 540, 60, { note: 'hello' }), { status: 201, statusText: 'Created' });
      const created = await creating;

      expect(created.id).toBe('srv-1');
      expect(store.entries().map((e) => e.id)).toEqual(['srv-1']);
    });

    it('rolls back the temporary entry and rethrows a typed error on failure', async () => {
      await seed(entry('a', 0, 15));
      const creating = store.create(input);
      expect(store.entries()).toHaveLength(2);
      const f = fail('VALIDATION_FAILED', 400);
      expectReq('POST', '/api/v1/entries').flush(f.body, f.opts);

      const error = await creating.catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).code).toBe('VALIDATION_FAILED');
      expect(store.entries().map((e) => e.id)).toEqual(['a']);
    });

    it('rejects with ENTRY_OVERLAP without any request when the slot is booked locally', async () => {
      await seed(entry('a', 570, 30)); // 09:30-10:00
      const error = await store.create(input).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).code).toBe('ENTRY_OVERLAP');
      expect((error as ApiError).status).toBe(409);
      http.expectNone('/api/v1/entries');
      expect(store.entries().map((e) => e.id)).toEqual(['a']);
    });

    it('allows an entry that merely touches an existing one', async () => {
      await seed(entry('a', 480, 60)); // 08:00-09:00
      const creating = store.create(input); // 09:00-10:00
      expectReq('POST', '/api/v1/entries').flush(entry('b', 540, 60), {
        status: 201,
        statusText: 'Created',
      });
      await creating;
      expect(store.entries().map((e) => e.id)).toEqual(['a', 'b']);
    });

    it('does not treat other days as overlapping', async () => {
      await seed(entry('a', 540, 60, { date: '2026-03-11' }));
      const creating = store.create(input);
      expectReq('POST', '/api/v1/entries').flush(entry('b', 540, 60), {
        status: 201,
        statusText: 'Created',
      });
      await creating;
      expect(store.entries()).toHaveLength(2);
    });

    it('de-duplicates the realtime echo that arrives before the REST response', async () => {
      await seed();
      const creating = store.create(input);
      const server = entry('srv-1', 540, 60);

      events$.next({ type: 'entry.created', sentAt: server.createdAt, entry: server });
      expect(store.entries().map((e) => e.id)).toEqual(['srv-1']);

      expectReq('POST', '/api/v1/entries').flush(server, { status: 201, statusText: 'Created' });
      await creating;
      expect(store.entries().map((e) => e.id)).toEqual(['srv-1']);
    });

    it('de-duplicates the realtime echo that arrives after the REST response', async () => {
      await seed();
      const creating = store.create(input);
      const server = entry('srv-1', 540, 60);
      expectReq('POST', '/api/v1/entries').flush(server, { status: 201, statusText: 'Created' });
      await creating;

      events$.next({ type: 'entry.created', sentAt: server.createdAt, entry: server });
      expect(store.entries()).toHaveLength(1);
    });

    it('keeps the placeholder of an in-flight create across a reload', async () => {
      await seed();
      const creating = store.create(input);
      const reloading = store.reload();
      expectReq('GET', '/api/v1/entries').flush([]);
      await reloading;
      expect(store.entries().map((e) => e.id)).toEqual(['tmp-1']);

      expectReq('POST', '/api/v1/entries').flush(entry('srv-1', 540, 60), {
        status: 201,
        statusText: 'Created',
      });
      await creating;
      expect(store.entries().map((e) => e.id)).toEqual(['srv-1']);
    });
  });

  describe('update', () => {
    it('applies the patch optimistically and stores the server version', async () => {
      await seed(entry('a', 480, 60, { note: 'old' }));
      const updating = store.update('a', { note: 'new', durationMinutes: 30 });
      expect(store.entries()[0]).toMatchObject({ note: 'new', durationMinutes: 30 });

      const req = expectReq('PATCH', '/api/v1/entries/a');
      expect(req.request.body).toEqual({ note: 'new', durationMinutes: 30 });
      req.flush(entry('a', 480, 30, { note: 'new', updatedAt: '2026-03-10T09:00:00Z' }));
      const saved = await updating;

      expect(saved.updatedAt).toBe('2026-03-10T09:00:00Z');
      expect(store.entries()[0].updatedAt).toBe('2026-03-10T09:00:00Z');
    });

    it('rolls back to the previous values when the request fails', async () => {
      await seed(entry('a', 480, 60, { note: 'old' }));
      const updating = store.update('a', { note: 'new' });
      expect(store.entries()[0].note).toBe('new');
      const f = fail('INTERNAL', 500);
      expectReq('PATCH', '/api/v1/entries/a').flush(f.body, f.opts);

      await expect(updating).rejects.toMatchObject({ code: 'INTERNAL' });
      expect(store.entries()[0].note).toBe('old');
    });

    it('does not roll back over a newer entry.updated that arrived while the PATCH was in flight', async () => {
      await seed(entry('a', 480, 60, { note: 'old' }));
      const updating = store.update('a', { note: 'mine' });
      expect(store.entries()[0].note).toBe('mine');

      events$.next({
        type: 'entry.updated',
        sentAt: '2026-03-10T09:00:00Z',
        entry: entry('a', 480, 60, { note: 'remote', updatedAt: '2026-03-10T09:00:00Z' }),
      });
      expect(store.entries()[0].note).toBe('remote');

      const f = fail('INTERNAL', 500);
      expectReq('PATCH', '/api/v1/entries/a').flush(f.body, f.opts);
      await expect(updating).rejects.toMatchObject({ code: 'INTERNAL' });

      expect(store.entries()[0]).toMatchObject({
        note: 'remote',
        updatedAt: '2026-03-10T09:00:00Z',
      });
    });

    it('rejects with ENTRY_OVERLAP locally, without a request', async () => {
      await seed(entry('a', 480, 60), entry('b', 600, 60));
      const error = await store.update('a', { durationMinutes: 135 }).catch((e: unknown) => e);
      expect((error as ApiError).code).toBe('ENTRY_OVERLAP');
      http.expectNone('/api/v1/entries/a');
    });

    it('may grow an entry up to the neighbour boundary', async () => {
      await seed(entry('a', 480, 60), entry('b', 600, 60));
      const updating = store.update('a', { durationMinutes: 120 });
      // 08:00 + 120 = 10:00 touches b (10:00) -> allowed
      expectReq('PATCH', '/api/v1/entries/a').flush(entry('a', 480, 120));
      await updating;
      expect(store.entries()[0].durationMinutes).toBe(120);
    });

    it('rejects with NOT_FOUND for an unknown id', async () => {
      await seed();
      await expect(store.update('ghost', { note: 'x' })).rejects.toMatchObject({
        code: 'NOT_FOUND',
        status: 404,
      });
      http.expectNone('/api/v1/entries/ghost');
    });

    it('re-sorts after moving an entry', async () => {
      await seed(entry('a', 480, 60), entry('b', 600, 60));
      const updating = store.update('a', { startMinute: 720 });
      expect(store.entries().map((e) => e.id)).toEqual(['b', 'a']);
      expectReq('PATCH', '/api/v1/entries/a').flush(entry('a', 720, 60));
      await updating;
    });
  });

  describe('remove', () => {
    it('removes optimistically and calls DELETE', async () => {
      await seed(entry('a', 480, 60), entry('b', 600, 60));
      const removing = store.remove('a');
      expect(store.entries().map((e) => e.id)).toEqual(['b']);
      expectReq('DELETE', '/api/v1/entries/a').flush(null, {
        status: 204,
        statusText: 'No Content',
      });
      await removing;
      expect(store.entries().map((e) => e.id)).toEqual(['b']);
    });

    it('restores the entry when deletion fails', async () => {
      await seed(entry('a', 480, 60), entry('b', 600, 60));
      const removing = store.remove('a');
      const f = fail('INTERNAL', 500);
      expectReq('DELETE', '/api/v1/entries/a').flush(f.body, f.opts);

      await expect(removing).rejects.toMatchObject({ code: 'INTERNAL' });
      expect(store.entries().map((e) => e.id)).toEqual(['a', 'b']);
    });

    it('ignores a 404 because the entry is already gone', async () => {
      await seed(entry('a', 480, 60));
      const removing = store.remove('a');
      const f = fail('NOT_FOUND', 404);
      expectReq('DELETE', '/api/v1/entries/a').flush(f.body, f.opts);

      await expect(removing).resolves.toBeUndefined();
      expect(store.entries()).toEqual([]);
    });

    it('still deletes an entry outside the loaded range on the server', async () => {
      await seed(entry('a', 480, 60));
      const removing = store.remove('elsewhere');
      expectReq('DELETE', '/api/v1/entries/elsewhere').flush(null, {
        status: 204,
        statusText: 'No Content',
      });
      await removing;
      expect(store.entries().map((e) => e.id)).toEqual(['a']);
    });

    it('rethrows a failure for an entry outside the loaded range without touching the cache', async () => {
      await seed(entry('a', 480, 60));
      const removing = store.remove('elsewhere');
      const f = fail('INTERNAL', 500);
      expectReq('DELETE', '/api/v1/entries/elsewhere').flush(f.body, f.opts);

      await expect(removing).rejects.toMatchObject({ code: 'INTERNAL' });
      expect(store.entries().map((e) => e.id)).toEqual(['a']);
    });
  });

  describe('realtime events', () => {
    const sentAt = '2026-03-10T10:00:00Z';

    it('entry.created adds an entry from another device', async () => {
      await seed(entry('a', 480, 60));
      events$.next({ type: 'entry.created', sentAt, entry: entry('b', 600, 30) });
      expect(store.entries().map((e) => e.id)).toEqual(['a', 'b']);
    });

    it('entry.updated replaces the entry when it is newer', async () => {
      await seed(entry('a', 480, 60));
      events$.next({
        type: 'entry.updated',
        sentAt,
        entry: entry('a', 480, 60, { note: 'remote', updatedAt: '2026-03-10T09:00:00Z' }),
      });
      expect(store.entries()[0].note).toBe('remote');
    });

    it('ignores an entry.updated with an older updatedAt', async () => {
      await seed(entry('a', 480, 60, { note: 'current', updatedAt: '2026-03-10T09:00:00Z' }));
      events$.next({
        type: 'entry.updated',
        sentAt,
        entry: entry('a', 480, 60, { note: 'stale', updatedAt: '2026-03-10T08:30:00Z' }),
      });
      expect(store.entries()[0].note).toBe('current');
    });

    describe('updatedAt comparison is numeric (Date.parse), not lexicographic', () => {
      const updated = (note: string, updatedAt: string) => entry('a', 480, 60, { note, updatedAt });

      it('replaces a microsecond timestamp with a newer fractional one', async () => {
        await seed(updated('current', '2026-03-02T10:00:00.123456Z'));
        events$.next({
          type: 'entry.updated',
          sentAt,
          entry: updated('newer', '2026-03-02T10:00:00.5Z'),
        });
        expect(store.entries()[0].note).toBe('newer');
      });

      it('ignores an older timestamp that sorts after the existing one as a string', async () => {
        // '.12Z' > '.123Z' lexicographically ('Z' > '3') but is 120 ms < 123 ms.
        await seed(updated('current', '2026-03-02T10:00:00.123Z'));
        events$.next({
          type: 'entry.updated',
          sentAt,
          entry: updated('stale', '2026-03-02T10:00:00.12Z'),
        });
        expect(store.entries()[0].note).toBe('current');
      });

      it('ignores a whole-second timestamp older than a fractional one in the same second', async () => {
        // '...00Z' > '...00.5Z' lexicographically ('Z' > '.') but is 500 ms older.
        await seed(updated('current', '2026-03-02T10:00:00.5Z'));
        events$.next({
          type: 'entry.updated',
          sentAt,
          entry: updated('stale', '2026-03-02T10:00:00Z'),
        });
        expect(store.entries()[0].note).toBe('current');
      });

      it('ignores a millisecond timestamp older than a microsecond one', async () => {
        await seed(updated('current', '2026-03-02T10:00:00.456789Z'));
        events$.next({
          type: 'entry.updated',
          sentAt,
          entry: updated('stale', '2026-03-02T10:00:00.123Z'),
        });
        expect(store.entries()[0].note).toBe('current');
      });
    });

    it('removes an entry that moved out of the visible range', async () => {
      await seed(entry('a', 480, 60));
      events$.next({
        type: 'entry.updated',
        sentAt,
        entry: entry('a', 480, 60, { date: '2026-04-01', updatedAt: '2026-03-10T09:00:00Z' }),
      });
      expect(store.entries()).toEqual([]);
    });

    it('does not add events for entries outside the visible range', async () => {
      await seed();
      events$.next({
        type: 'entry.created',
        sentAt,
        entry: entry('far', 480, 60, { date: '2025-01-01' }),
      });
      expect(store.entries()).toEqual([]);
    });

    it('entry.deleted removes the entry', async () => {
      await seed(entry('a', 480, 60), entry('b', 600, 60));
      events$.next({ type: 'entry.deleted', sentAt, id: 'a' });
      expect(store.entries().map((e) => e.id)).toEqual(['b']);
    });

    it('ignores timer and project events', async () => {
      await seed(entry('a', 480, 60));
      events$.next({ type: 'timer.updated', sentAt, timer: { running: false } });
      events$.next({ type: 'project.deleted', sentAt, id: 'p1' });
      expect(store.entries()).toHaveLength(1);
    });
  });

  describe('upsertMany', () => {
    it('merges several entries, e.g. from a timer stop', async () => {
      await seed(entry('a', 0, 15));
      store.upsertMany([entry('b', 60, 15), entry('c', 120, 15)]);
      expect(store.entries().map((e) => e.id)).toEqual(['a', 'b', 'c']);
    });
  });
});
