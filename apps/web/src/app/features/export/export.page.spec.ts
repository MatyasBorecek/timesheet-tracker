import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { Project, provideApiConfiguration } from '../../core/api/generated';
import { RealtimeService } from '../../core/realtime/realtime.service';
import { NOW } from '../../core/time/now';
import { DownloadService } from '../../shared/download.service';
import { ProjectsStore } from '../../stores/projects.store';
import { ExportPage } from './export.page';

const project = (id: string, name: string, archived = false): Project => ({
  id,
  name,
  color: '#336699',
  archived,
  createdAt: '2026-01-01T00:00:00Z',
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
        { provide: NOW, useValue: () => Date.parse('2026-03-10T12:00:00') },
        { provide: DownloadService, useValue: { save } },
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

  afterEach(() => http.verify());

  async function settle(): Promise<void> {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  }

  const input = (id: string) => root.querySelector<HTMLInputElement>(`#${id}`)!;
  const select = (id: string) => root.querySelector<HTMLSelectElement>(`#${id}`)!;
  const submitButton = () => root.querySelector<HTMLButtonElement>('button[type="submit"]')!;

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

  const exportReq = () =>
    http.expectOne((r) => r.method === 'GET' && r.url === '/api/v1/reports/export');

  it('defaults to the current month, CSV and all projects', () => {
    expect(input('x-from').value).toBe('2026-03-01');
    expect(input('x-to').value).toBe('2026-03-31');
    expect(select('x-format').value).toBe('csv');
    expect(select('x-project').value).toBe('');
    expect(submitButton().disabled).toBe(false);
    expect(root.querySelector('[role="alert"]')).toBeNull();
  });

  it('offers all projects, marking archived ones', () => {
    const labels = Array.from(select('x-project').options).map((o) => o.textContent?.trim());
    expect(labels).toEqual(['All projects', 'Alpha', 'Beta (archived)']);
  });

  describe('validation', () => {
    it.each([
      ['a missing from date', '', '2026-03-31', 'Choose both dates.'],
      ['a missing to date', '2026-03-01', '', 'Choose both dates.'],
      ['from after to', '2026-03-20', '2026-03-10', '“From” must not be after “To”.'],
      ['more than 366 days', '2025-01-01', '2026-03-31', 'The range may span at most 366 days.'],
    ])('blocks %s', async (_name, from, to, message) => {
      await setDate('x-from', from);
      await setDate('x-to', to);

      expect(root.querySelector('.field-error')?.textContent).toContain(message);
      expect(submitButton().disabled).toBe(true);
      submitButton().click();
      await settle();
      http.expectNone('/api/v1/reports/export');
      expect(save).not.toHaveBeenCalled();
    });

    it('accepts exactly 366 days and a single day', async () => {
      await setDate('x-from', '2025-03-01');
      await setDate('x-to', '2026-03-01'); // 366 days inclusive
      expect(root.querySelector('.field-error')).toBeNull();
      expect(submitButton().disabled).toBe(false);

      await setDate('x-from', '2026-03-05');
      await setDate('x-to', '2026-03-05');
      expect(root.querySelector('.field-error')).toBeNull();
    });
  });

  describe('CSV', () => {
    it('requests the range as csv, saves the text and confirms', async () => {
      submitButton().click();
      const req = exportReq();
      expect(req.request.params.get('from')).toBe('2026-03-01');
      expect(req.request.params.get('to')).toBe('2026-03-31');
      expect(req.request.params.get('format')).toBe('csv');
      expect(req.request.params.has('projectId')).toBe(false);
      expect(req.request.responseType).toBe('text');
      const csv = '﻿date,project\r\n2026-03-02,Alpha\r\n';
      req.flush(csv);
      await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
      await settle();

      const [blob, filename] = save.mock.calls[0];
      expect(filename).toBe('stint-2026-03-01_2026-03-31.csv');
      expect(blob.type).toBe('text/csv;charset=utf-8');
      expect(await readBlob(blob)).toContain('2026-03-02,Alpha');
      expect(root.querySelector('.alert.info')?.textContent).toContain('Export downloaded.');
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
        submitButton().click();
        exportReq().flush('date,project\r\n2026-03-02,Alpha\r\n');
        await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));

        const bytes = await readBytes(save.mock.calls[0][0]);
        expect(bytes.slice(0, 3)).toEqual(BOM_BYTES);
        expect(countBoms(bytes)).toBe(1);
        expect(new TextDecoder().decode(new Uint8Array(bytes.slice(3)))).toBe(
          'date,project\r\n2026-03-02,Alpha\r\n',
        );
      });

      it('does not double the BOM when the text already starts with it', async () => {
        submitButton().click();
        exportReq().flush('﻿date,project\r\n');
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
      submitButton().click();

      const req = exportReq();
      expect(req.request.params.get('projectId')).toBe('p1');
      expect(req.request.params.get('from')).toBe('2026-02-01');
      req.flush('date\r\n');
      await vi.waitFor(() => expect(save).toHaveBeenCalled());
      expect(save.mock.calls[0][1]).toBe('stint-2026-02-01_2026-02-28.csv');
    });

    it('is busy while the request is in flight and ignores repeat submits', async () => {
      submitButton().click();
      await settle();
      expect(submitButton().disabled).toBe(true);
      expect(submitButton().textContent?.trim()).toBe('Exporting…');

      const req = exportReq();
      req.flush('date\r\n');
      await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
      await settle();
      expect(submitButton().disabled).toBe(false);
    });
  });

  describe('JSON', () => {
    it('requests json and saves pretty-printed data', async () => {
      await choose('x-format', 'json');
      submitButton().click();

      const req = exportReq();
      expect(req.request.params.get('format')).toBe('json');
      const data = { from: '2026-03-01', to: '2026-03-31', entries: [] };
      req.flush(data);
      await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));

      const [blob, filename] = save.mock.calls[0];
      expect(filename).toBe('stint-2026-03-01_2026-03-31.json');
      expect(blob.type).toBe('application/json');
      expect(JSON.parse(await readBlob(blob))).toEqual(data);
      await settle();
      expect(root.querySelector('.alert.info')?.textContent).toContain('Export downloaded.');
    });
  });

  describe('failures', () => {
    it('shows the server message and does not save', async () => {
      await choose('x-format', 'json');
      submitButton().click();
      exportReq().flush(
        { type: 'about:blank', title: 'Internal', status: 500, code: 'INTERNAL', detail: 'Boom' },
        { status: 500, statusText: 'Server Error' },
      );
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(root.querySelector('.alert.error')?.textContent).toContain('Boom');
      });
      expect(save).not.toHaveBeenCalled();
      expect(root.querySelector('.alert.info')).toBeNull();
      expect(submitButton().disabled).toBe(false);
    });

    it('maps RANGE_TOO_LARGE to the range hint', async () => {
      await choose('x-format', 'json');
      submitButton().click();
      exportReq().flush(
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
        expect(root.querySelector('.alert.error')?.textContent).toContain(
          'The range may span at most 366 days.',
        );
      });
    });

    it('surfaces an error of the text (csv) response', async () => {
      submitButton().click();
      exportReq().flush(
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
        expect(root.querySelector('.alert.error')).not.toBeNull();
      });
      expect(save).not.toHaveBeenCalled();
    });

    it('clears a previous error on the next attempt', async () => {
      await choose('x-format', 'json');
      submitButton().click();
      exportReq().flush(
        { type: 'about:blank', title: 'x', status: 500, code: 'INTERNAL', detail: 'Boom' },
        { status: 500, statusText: 'Server Error' },
      );
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(root.querySelector('.alert.error')).not.toBeNull();
      });

      submitButton().click();
      exportReq().flush({ entries: [] });
      await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
      await settle();
      expect(root.querySelector('.alert.error')).toBeNull();
      expect(root.querySelector('.alert.info')).not.toBeNull();
    });
  });
});
