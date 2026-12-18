import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { ExportJson, Project, TimeEntry, provideApiConfiguration } from '../../core/api/generated';
import { RealtimeService } from '../../core/realtime/realtime.service';
import { NOW } from '../../core/time/now';
import { DownloadService } from '../../shared/download.service';
import { ToastService } from '../../shared/ui/toast.service';
import { ProjectsStore } from '../../stores/projects.store';
import { EXPORT_PREVIEW_DELAY, ExportPage } from './export.page';

const project = (id: string, name: string, archived = false, clientName?: string): Project => ({
  id,
  name,
  color: '#336699',
  archived,
  clientName,
  createdAt: '2026-01-01T00:00:00Z',
});

const entry = (
  i: number,
  date: string,
  startMinute: number,
  durationMinutes = 60,
  note = '',
): TimeEntry => ({
  id: `e${i}`,
  date,
  startMinute,
  durationMinutes,
  note,
  projectId: 'p1',
  source: 'manual',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
});

const exportData = (entries: TimeEntry[]): ExportJson => ({
  from: '2026-03-09',
  to: '2026-03-15',
  generatedAt: '2026-03-10T12:00:00Z',
  projects: [project('p1', 'Alpha', false, 'Acme, Inc.')],
  entries,
});

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

describe('ExportPage', () => {
  let fixture: ComponentFixture<ExportPage>;
  let http: HttpTestingController;
  let root: HTMLElement;
  let save: ReturnType<typeof vi.fn<(blob: Blob, filename: string) => void>>;

  beforeEach(async () => {
    save = vi.fn<(blob: Blob, filename: string) => void>();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideApiConfiguration('/api/v1'),
        {
          provide: RealtimeService,
          useValue: { events$: new Subject<never>(), resync$: new Subject<void>() },
        },
        // Tuesday; its week runs 2026-03-09 … 2026-03-15.
        { provide: NOW, useValue: () => Date.parse('2026-03-10T12:00:00') },
        { provide: DownloadService, useValue: { save } },
        { provide: EXPORT_PREVIEW_DELAY, useValue: 0 },
      ],
    });
    http = TestBed.inject(HttpTestingController);

    const loading = TestBed.inject(ProjectsStore).load();
    http
      .expectOne((r) => r.url === '/api/v1/projects')
      .flush([project('p1', 'Alpha'), project('p2', 'Beta', true)]);
    await loading;

    fixture = TestBed.createComponent(ExportPage);
    root = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    await settle();
  });

  afterEach(() => {
    for (const req of pendingExports()) req.flush(exportData([]));
    http.verify();
  });

  async function settle(): Promise<void> {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  }

  const isExport = (r: { method: string; url: string }) =>
    r.method === 'GET' && r.url === '/api/v1/reports/export';
  const pendingExports = (): TestRequest[] => http.match(isExport);

  /** Answers every pending preview request (the latest one wins) and renders. */
  async function flushPreview(entries: TimeEntry[] = []): Promise<TestRequest[]> {
    const reqs = pendingExports();
    for (const req of reqs) req.flush(exportData(entries));
    await settle();
    await settle();
    return reqs;
  }

  const input = (id: string) => root.querySelector<HTMLInputElement>(`#${id}`)!;
  const select = (id: string) => root.querySelector<HTMLSelectElement>(`#${id}`)!;
  const submitButton = () => root.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const copyButton = () =>
    Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === 'Copy',
    )!;
  const toasts = () => TestBed.inject(ToastService).toasts();
  const errorBanner = () => root.querySelector('[data-testid="export-error"]');
  const previewBox = () => root.querySelector<HTMLPreElement>('pre.prev');

  async function setDate(id: string, value: string): Promise<void> {
    const el = input(id);
    el.value = value;
    el.dispatchEvent(new Event('input'));
    await settle();
  }

  async function choose(id: string, value: string): Promise<void> {
    const el = select(id);
    el.value = value;
    el.dispatchEvent(new Event('change'));
    await settle();
  }

  async function download(): Promise<TestRequest> {
    await flushPreview();
    submitButton().click();
    const reqs = pendingExports(); // match() takes them off the open list
    expect(reqs).toHaveLength(1);
    return reqs[0];
  }

  it('defaults to the current week, CSV and all projects', async () => {
    expect(input('x-from').value).toBe('2026-03-09');
    expect(input('x-to').value).toBe('2026-03-15');
    expect(select('x-range').value).toBe('week');
    expect(select('x-format').value).toBe('csv');
    expect(select('x-project').value).toBe('');
    expect(submitButton().disabled).toBe(false);
    expect(submitButton().textContent?.trim()).toBe('Download');
    expect(root.querySelector('[role="alert"]')).toBeNull();
    expect(root.textContent).toContain('stint-2026-03-09_2026-03-15.csv');
    await flushPreview();
  });

  it('offers all projects, marking archived ones', async () => {
    const labels = Array.from(select('x-project').options).map((o) => o.textContent?.trim());
    expect(labels).toEqual(['All projects', 'Alpha', 'Beta (archived)']);
    await flushPreview();
  });

  describe('range presets', () => {
    it.each([
      ['last-week', '2026-03-02', '2026-03-08'],
      ['month', '2026-03-01', '2026-03-31'],
      ['last-30', '2026-02-09', '2026-03-10'],
      ['week', '2026-03-09', '2026-03-15'],
    ])('%s fills the dates', async (key, from, to) => {
      await flushPreview();
      await choose('x-range', key === 'week' ? 'month' : 'week');
      await choose('x-range', key);
      expect(input('x-from').value).toBe(from);
      expect(input('x-to').value).toBe(to);
      const [req] = (await flushPreview()).slice(-1);
      expect(req.request.params.get('from')).toBe(from);
      expect(req.request.params.get('to')).toBe(to);
    });

    it('switches to custom when a date is edited', async () => {
      await flushPreview();
      await setDate('x-from', '2026-03-03');
      expect(select('x-range').value).toBe('custom');
      await flushPreview();
    });

    it('keeps the dates when custom is picked', async () => {
      await flushPreview();
      await choose('x-range', 'custom');
      expect(select('x-range').value).toBe('custom');
      expect(input('x-from').value).toBe('2026-03-09');
      expect(pendingExports()).toHaveLength(0);
    });
  });

  describe('validation', () => {
    it.each([
      ['a missing from date', '', '2026-03-31', 'Choose both dates.'],
      ['a missing to date', '2026-03-01', '', 'Choose both dates.'],
      ['from after to', '2026-03-20', '2026-03-10', '“From” must not be after “To”.'],
    ])('blocks %s', async (_name, from, to, message) => {
      await flushPreview();
      await setDate('x-from', from);
      await setDate('x-to', to);
      await flushPreview();

      expect(root.querySelector('.field-error')?.textContent).toContain(message);
      expect(input('x-from').getAttribute('aria-invalid')).toBe('true');
      expect(submitButton().disabled).toBe(true);
      expect(copyButton().disabled).toBe(true);
      expect(root.textContent).toContain('Fix the range to see a preview.');
      submitButton().click();
      await settle();
      expect(pendingExports()).toHaveLength(0);
      expect(save).not.toHaveBeenCalled();
    });

    it('shows a range-too-large banner over 366 days', async () => {
      await flushPreview();
      await setDate('x-from', '2025-01-01');
      await setDate('x-to', '2026-03-31');
      await flushPreview();

      const banner = root.querySelector('.banner[role="alert"]');
      expect(banner?.textContent).toContain('Range too large');
      expect(banner?.textContent).toContain('The range may span at most 366 days.');
      expect(banner?.textContent).toContain('RANGE_TOO_LARGE');
      expect(submitButton().disabled).toBe(true);
    });

    it('accepts exactly 366 days and a single day', async () => {
      await setDate('x-from', '2025-03-01');
      await setDate('x-to', '2026-03-01'); // 366 days inclusive
      expect(root.querySelector('.field-error')).toBeNull();
      expect(submitButton().disabled).toBe(false);

      await setDate('x-from', '2026-03-05');
      await setDate('x-to', '2026-03-05');
      expect(root.querySelector('.field-error')).toBeNull();
      await flushPreview();
    });
  });

  describe('preview', () => {
    it('shows a skeleton while the first preview loads', () => {
      expect(root.querySelector('.xprev .skel')).not.toBeNull();
      expect(root.textContent).toContain('Loading preview…');
    });

    it('requests the json export of the range and project', async () => {
      const [first] = await flushPreview();
      expect(first.request.params.get('format')).toBe('json');
      expect(first.request.params.get('from')).toBe('2026-03-09');
      expect(first.request.params.has('projectId')).toBe(false);

      await choose('x-project', 'p1');
      const [second] = await flushPreview();
      expect(second.request.params.get('projectId')).toBe('p1');
    });

    it('lists the first six rows as CSV, sorted, with a remainder and meta', async () => {
      const entries = [
        entry(1, '2026-03-10', 600, 30, 'said "hi", left'),
        entry(2, '2026-03-09', 540),
        ...[3, 4, 5, 6, 7, 8].map((i) => entry(i, '2026-03-11', i * 60)),
      ];
      await flushPreview(entries);

      const text = previewBox()!.textContent!;
      const lines = text.split('\n');
      expect(lines[0]).toBe('date,start,end,durationMinutes,project,client,note');
      expect(lines[1]).toBe('2026-03-09,09:00,10:00,60,Alpha,"Acme, Inc.",');
      expect(lines[2]).toBe('2026-03-10,10:00,10:30,30,Alpha,"Acme, Inc.","said ""hi"", left"');
      expect(lines).toHaveLength(7);
      expect(root.textContent).toContain('+ 2 more rows');
      expect(root.textContent).toContain('8 entries · 7:30 h');
      expect(previewBox()!.getAttribute('aria-label')).toBe('Export preview');
      expect(previewBox()!.tabIndex).toBe(0);
    });

    it('shows two entries as JSON for the json format', async () => {
      await flushPreview([
        entry(1, '2026-03-09', 540),
        entry(2, '2026-03-09', 600),
        entry(3, '2026-03-10', 0),
      ]);
      await choose('x-format', 'json');

      const shown = JSON.parse(previewBox()!.textContent!) as { start: string }[];
      expect(shown.map((r) => r.start)).toEqual(['09:00', '10:00']);
      expect(root.textContent).toContain('+ 1 more entry');
      expect(root.textContent).toContain('stint-2026-03-09_2026-03-15.json');
    });

    it('shows an empty state when the range holds no entries', async () => {
      await flushPreview([]);
      expect(root.querySelector('[data-testid="export-empty"]')?.textContent).toContain(
        'No entries in this range',
      );
      expect(previewBox()).toBeNull();
      expect(root.textContent).toContain('0 entries · 0:00 h');
    });

    it('says when the preview cannot load', async () => {
      pendingExports()[0].flush(
        { type: 'about:blank', title: 'x', status: 500, code: 'INTERNAL', detail: 'Boom' },
        { status: 500, statusText: 'Server Error' },
      );
      await settle();
      await settle();
      expect(root.textContent).toContain('Preview unavailable: Boom');
      expect(submitButton().disabled).toBe(false);
    });

    it('ignores a stale preview that answers after a newer one', async () => {
      const [stale] = pendingExports();
      await choose('x-project', 'p1');
      const fresh = pendingExports().find((r) => r.request.params.get('projectId') === 'p1')!;
      fresh.flush(exportData([]));
      await settle();
      stale.flush(exportData([entry(1, '2026-03-09', 540)]));
      await settle();
      await settle();
      expect(root.querySelector('[data-testid="export-empty"]')).not.toBeNull();
    });
  });

  describe('CSV download', () => {
    it('requests the range as csv, saves the text and confirms', async () => {
      const req = await download();
      expect(req.request.params.get('from')).toBe('2026-03-09');
      expect(req.request.params.get('to')).toBe('2026-03-15');
      expect(req.request.params.get('format')).toBe('csv');
      expect(req.request.params.has('projectId')).toBe(false);
      expect(req.request.responseType).toBe('text');
      req.flush('﻿date,project\r\n2026-03-10,Alpha\r\n');
      await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
      await settle();

      const [blob, filename] = save.mock.calls[0];
      expect(filename).toBe('stint-2026-03-09_2026-03-15.csv');
      expect(blob.type).toBe('text/csv;charset=utf-8');
      expect(await readBlob(blob)).toContain('2026-03-10,Alpha');
      expect(toasts().at(-1)).toMatchObject({
        kind: 'live',
        message: 'Exported to stint-2026-03-09_2026-03-15.csv',
      });
      expect(submitButton().textContent?.trim()).toBe('Download');
    });

    describe('UTF-8 BOM', () => {
      const BOM_BYTES = [0xef, 0xbb, 0xbf];

      function readBytes(blob: Blob): Promise<number[]> {
        return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(Array.from(new Uint8Array(reader.result as ArrayBuffer)));
          reader.onerror = () => reject(reader.error);
          reader.readAsArrayBuffer(blob);
        });
      }

      const countBoms = (bytes: number[]): number => {
        let count = 0;
        for (let i = 0; i + 2 < bytes.length; i++) {
          if (BOM_BYTES.every((b, j) => bytes[i + j] === b)) count++;
        }
        return count;
      };

      it('prefixes the saved blob with a BOM when the decoded text lacks it', async () => {
        (await download()).flush('date,project\r\n2026-03-02,Alpha\r\n');
        await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));

        const bytes = await readBytes(save.mock.calls[0][0]);
        expect(bytes.slice(0, 3)).toEqual(BOM_BYTES);
        expect(countBoms(bytes)).toBe(1);
        expect(new TextDecoder().decode(new Uint8Array(bytes.slice(3)))).toBe(
          'date,project\r\n2026-03-02,Alpha\r\n',
        );
      });

      it('does not double the BOM when the text already starts with it', async () => {
        (await download()).flush('﻿date,project\r\n');
        await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));

        const bytes = await readBytes(save.mock.calls[0][0]);
        expect(bytes.slice(0, 3)).toEqual(BOM_BYTES);
        expect(countBoms(bytes)).toBe(1);
        expect(new TextDecoder().decode(new Uint8Array(bytes.slice(3)))).toBe('date,project\r\n');
      });
    });

    it('filters by project and uses the chosen dates in the filename', async () => {
      await setDate('x-from', '2026-02-01');
      await setDate('x-to', '2026-02-28');
      await choose('x-project', 'p1');

      const req = await download();
      expect(req.request.params.get('projectId')).toBe('p1');
      expect(req.request.params.get('from')).toBe('2026-02-01');
      req.flush('date\r\n');
      await vi.waitFor(() => expect(save).toHaveBeenCalled());
      expect(save.mock.calls[0][1]).toBe('stint-2026-02-01_2026-02-28.csv');
    });

    it('is busy while the request is in flight and ignores repeat submits', async () => {
      const req = await download();
      await settle();
      expect(submitButton().disabled).toBe(true);
      expect(submitButton().getAttribute('aria-busy')).toBe('true');
      expect(submitButton().textContent?.trim()).toBe('Exporting…');
      expect(copyButton().disabled).toBe(true);

      req.flush('date\r\n');
      await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
      await settle();
      expect(submitButton().disabled).toBe(false);
    });
  });

  describe('JSON download', () => {
    it('requests json and saves pretty-printed data', async () => {
      await choose('x-format', 'json');
      const req = await download();
      expect(req.request.params.get('format')).toBe('json');
      const data = exportData([entry(1, '2026-03-09', 540)]);
      req.flush(data);
      await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));

      const [blob, filename] = save.mock.calls[0];
      expect(filename).toBe('stint-2026-03-09_2026-03-15.json');
      expect(blob.type).toBe('application/json');
      expect(JSON.parse(await readBlob(blob))).toEqual(data);
      expect(toasts().at(-1)?.message).toBe('Exported to stint-2026-03-09_2026-03-15.json');
    });
  });

  describe('copy', () => {
    let writeText: ReturnType<typeof vi.fn<(text: string) => Promise<void>>>;

    beforeEach(() => {
      writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText },
        configurable: true,
      });
    });

    afterEach(() => {
      Reflect.deleteProperty(navigator, 'clipboard');
    });

    it('copies the csv export without the BOM', async () => {
      await flushPreview();
      copyButton().click();
      const [req] = pendingExports();
      expect(req.request.params.get('format')).toBe('csv');
      req.flush('﻿date\r\n2026-03-09\r\n');
      await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith('date\r\n2026-03-09\r\n'));
      await settle();
      expect(save).not.toHaveBeenCalled();
      expect(toasts().at(-1)?.message).toBe('Copied the CSV export to the clipboard');
    });

    it('warns when the clipboard is blocked', async () => {
      writeText.mockRejectedValue(new Error('denied'));
      await flushPreview();
      copyButton().click();
      pendingExports()[0].flush('date\r\n');
      await vi.waitFor(() => expect(toasts().at(-1)?.kind).toBe('warn'));
      expect(toasts().at(-1)?.message).toContain('Clipboard is blocked');
    });
  });

  describe('failures', () => {
    it('shows the server message in a banner and does not save', async () => {
      await choose('x-format', 'json');
      (await download()).flush(
        { type: 'about:blank', title: 'Internal', status: 500, code: 'INTERNAL', detail: 'Boom' },
        { status: 500, statusText: 'Server Error' },
      );
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(errorBanner()?.textContent).toContain('Boom');
      });
      expect(errorBanner()?.textContent).toContain('Export failed');
      expect(errorBanner()?.getAttribute('role')).toBe('alert');
      expect(save).not.toHaveBeenCalled();
      expect(submitButton().disabled).toBe(false);
    });

    it('maps RANGE_TOO_LARGE to the range banner', async () => {
      await choose('x-format', 'json');
      (await download()).flush(
        {
          type: 'about:blank',
          title: 'Range too large',
          status: 400,
          code: 'RANGE_TOO_LARGE',
          detail: 'server wording',
        },
        { status: 400, statusText: 'Bad Request' },
      );
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(errorBanner()?.textContent).toContain('The range may span at most 366 days.');
      });
      expect(errorBanner()?.textContent).toContain('Range too large');
      expect(errorBanner()?.textContent).toContain('RANGE_TOO_LARGE');
    });

    it('surfaces an error of the text (csv) response', async () => {
      (await download()).flush(
        JSON.stringify({
          type: 'about:blank',
          title: 'Internal',
          status: 500,
          code: 'INTERNAL',
          detail: 'csv failed',
        }),
        { status: 500, statusText: 'Server Error' },
      );
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(errorBanner()).not.toBeNull();
      });
      expect(save).not.toHaveBeenCalled();
    });

    it('clears a previous error on the next attempt', async () => {
      await choose('x-format', 'json');
      (await download()).flush(
        { type: 'about:blank', title: 'x', status: 500, code: 'INTERNAL', detail: 'Boom' },
        { status: 500, statusText: 'Server Error' },
      );
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(errorBanner()).not.toBeNull();
      });

      (await download()).flush(exportData([]));
      await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
      await settle();
      expect(errorBanner()).toBeNull();
    });
  });
});
