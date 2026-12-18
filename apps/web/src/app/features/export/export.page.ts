import {
  ChangeDetectionStrategy,
  Component,
  InjectionToken,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { toApiError } from '../../core/api/api-error';
import { Api } from '../../core/api/generated';
import { exportEntries$Csv, exportEntries$Json } from '../../core/api/generated/functions';
import { NOW } from '../../core/time/now';
import {
  addDays,
  daysBetween,
  formatMinutes,
  isIsoDate,
  mondayOf,
  monthRange,
  todayIso,
} from '../../shared/dates';
import { DownloadService } from '../../shared/download.service';
import { IconComponent } from '../../shared/ui/icon.component';
import { ToastService } from '../../shared/ui/toast.service';
import { ProjectsStore } from '../../stores/projects.store';
import { EXPORT_COLUMNS, ExportRow, csvLine, exportRows } from './export-preview';

type Format = 'csv' | 'json';
type RangeKey = 'week' | 'last-week' | 'month' | 'last-30' | 'custom';
interface Validation {
  kind: 'dates' | 'order' | 'too-large';
  message: string;
}

const MAX_DAYS = 366;
const TOO_LARGE = `The range may span at most ${MAX_DAYS} days.`;
const PREVIEW_CSV_ROWS = 6;
const PREVIEW_JSON_ROWS = 2;
const BOM = '﻿';

/** Debounce (ms) before the live preview refetches after the range or project changes. */
export const EXPORT_PREVIEW_DELAY = new InjectionToken<number>('EXPORT_PREVIEW_DELAY', {
  factory: () => 250,
});

interface Preview {
  rows: ExportRow[] | null;
  loading: boolean;
  error: string | null;
}

@Component({
  selector: 'app-export-page',
  imports: [FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './export.page.html',
  styleUrl: './export.page.scss',
})
export class ExportPage {
  protected readonly projects = inject(ProjectsStore);
  private readonly api = inject(Api);
  private readonly download = inject(DownloadService);
  private readonly toast = inject(ToastService);
  private readonly previewDelay = inject(EXPORT_PREVIEW_DELAY);

  private readonly today = todayIso(inject(NOW)());
  protected readonly presets: readonly { key: Exclude<RangeKey, 'custom'>; label: string }[] = [
    { key: 'week', label: 'This week' },
    { key: 'last-week', label: 'Last week' },
    { key: 'month', label: 'This month' },
    { key: 'last-30', label: 'Last 30 days' },
  ];
  private readonly ranges: Record<Exclude<RangeKey, 'custom'>, { from: string; to: string }> =
    (() => {
      const monday = mondayOf(this.today);
      return {
        week: { from: monday, to: addDays(monday, 6) },
        'last-week': { from: addDays(monday, -7), to: addDays(monday, -1) },
        month: monthRange(this.today),
        'last-30': { from: addDays(this.today, -29), to: this.today },
      };
    })();

  protected readonly from = signal(this.ranges.week.from);
  protected readonly to = signal(this.ranges.week.to);
  protected readonly format = signal<Format>('csv');
  protected readonly projectId = signal('');
  private readonly customPicked = signal(false);
  protected readonly busy = signal<'download' | 'copy' | null>(null);
  protected readonly error = signal<{ title: string; message: string; code?: string } | null>(null);
  protected readonly preview = signal<Preview>({ rows: null, loading: false, error: null });

  /** The preset the dates match, or `custom`. */
  protected readonly range = computed<RangeKey>(() => {
    if (this.customPicked()) return 'custom';
    const from = this.from();
    const to = this.to();
    return (
      this.presets.find((p) => this.ranges[p.key].from === from && this.ranges[p.key].to === to)
        ?.key ?? 'custom'
    );
  });

  protected readonly validation = computed<Validation | null>(() => {
    const from = this.from();
    const to = this.to();
    if (!isIsoDate(from) || !isIsoDate(to)) return { kind: 'dates', message: 'Choose both dates.' };
    if (from > to) return { kind: 'order', message: '“From” must not be after “To”.' };
    if (daysBetween(from, to) + 1 > MAX_DAYS) return { kind: 'too-large', message: TOO_LARGE };
    return null;
  });

  protected readonly filename = computed(() =>
    this.validation() ? '' : `stint-${this.from()}_${this.to()}.${this.format()}`,
  );

  private readonly query = computed(() =>
    this.validation()
      ? null
      : { from: this.from(), to: this.to(), projectId: this.projectId() || undefined },
  );

  protected readonly previewMeta = computed(() => {
    const rows = this.preview().rows;
    if (!rows) return '';
    const minutes = rows.reduce((sum, r) => sum + Number(r.durationMinutes), 0);
    return `${rows.length} ${rows.length === 1 ? 'entry' : 'entries'} · ${formatMinutes(minutes)} h`;
  });

  /** Head line (CSV header) and body of the preview, plus how many rows it leaves out. */
  protected readonly previewText = computed(() => {
    const rows = this.preview().rows ?? [];
    if (this.format() === 'csv') {
      const shown = rows.slice(0, PREVIEW_CSV_ROWS);
      const more = rows.length - shown.length;
      return {
        head: EXPORT_COLUMNS.join(','),
        body: shown.map((r) => '\n' + csvLine(r)).join(''),
        more: more > 0 ? `+ ${more} more ${more === 1 ? 'row' : 'rows'}` : '',
      };
    }
    const shown = rows.slice(0, PREVIEW_JSON_ROWS);
    const more = rows.length - shown.length;
    return {
      head: '',
      body: JSON.stringify(shown, null, 2),
      more: more > 0 ? `+ ${more} more ${more === 1 ? 'entry' : 'entries'}` : '',
    };
  });

  private previewSeq = 0;

  constructor() {
    effect((onCleanup) => {
      const query = this.query();
      const seq = ++this.previewSeq;
      if (!query) {
        this.preview.set({ rows: null, loading: false, error: null });
        return;
      }
      this.preview.update((p) => ({ ...p, loading: true, error: null }));
      const timer = setTimeout(() => void this.loadPreview(query, seq), this.previewDelay);
      onCleanup(() => clearTimeout(timer));
    });
  }

  protected pickRange(key: RangeKey): void {
    this.error.set(null);
    if (key === 'custom') {
      this.customPicked.set(true);
      return;
    }
    this.customPicked.set(false);
    this.from.set(this.ranges[key].from);
    this.to.set(this.ranges[key].to);
  }

  protected setDate(which: 'from' | 'to', value: string): void {
    this.error.set(null);
    this.customPicked.set(true);
    (which === 'from' ? this.from : this.to).set(value);
  }

  protected async submit(): Promise<void> {
    const file = await this.fetchExport('download');
    if (!file) return;
    this.download.save(file.blob, file.filename);
    this.toast.success(`Exported to ${file.filename}`);
  }

  protected async copy(): Promise<void> {
    const file = await this.fetchExport('copy');
    if (!file) return;
    const blocked = 'Clipboard is blocked here. Select the preview and copy it by hand.';
    if (!navigator.clipboard?.writeText) {
      this.toast.warn(blocked);
      return;
    }
    try {
      await navigator.clipboard.writeText(file.text);
      this.toast.success(`Copied the ${this.formatLabel(file.format)} export to the clipboard`);
    } catch {
      this.toast.warn(blocked);
    }
  }

  protected formatLabel(format: Format): string {
    return format.toUpperCase();
  }

  private async fetchExport(
    action: 'download' | 'copy',
  ): Promise<{ blob: Blob; text: string; filename: string; format: Format } | null> {
    if (this.validation() || this.busy()) return null;
    const from = this.from();
    const to = this.to();
    const format = this.format();
    const projectId = this.projectId() || undefined;
    const filename = `stint-${from}_${to}.${format}`;
    this.busy.set(action);
    this.error.set(null);
    try {
      if (format === 'csv') {
        const csv = await this.api.invoke(exportEntries$Csv, { from, to, format, projectId });
        // The server sends a UTF-8 BOM so Excel detects the encoding; text decoding strips it,
        // so put it back for the file (but not for the clipboard).
        const text = csv.startsWith(BOM) ? csv.slice(1) : csv;
        const blob = new Blob([BOM + text], { type: 'text/csv;charset=utf-8' });
        return { blob, text, filename, format };
      }
      const data = await this.api.invoke(exportEntries$Json, { from, to, format, projectId });
      const text = JSON.stringify(data, null, 2);
      return { blob: new Blob([text], { type: 'application/json' }), text, filename, format };
    } catch (err) {
      const apiError = toApiError(err);
      this.error.set(
        apiError.hasCode('RANGE_TOO_LARGE')
          ? { title: 'Range too large', message: TOO_LARGE, code: 'RANGE_TOO_LARGE' }
          : { title: 'Export failed', message: apiError.userMessage },
      );
      return null;
    } finally {
      this.busy.set(null);
    }
  }

  private async loadPreview(
    query: { from: string; to: string; projectId?: string },
    seq: number,
  ): Promise<void> {
    try {
      const data = await this.api.invoke(exportEntries$Json, { ...query, format: 'json' });
      if (seq !== this.previewSeq) return;
      this.preview.set({ rows: exportRows(data), loading: false, error: null });
    } catch (err) {
      if (seq !== this.previewSeq) return;
      this.preview.set({ rows: null, loading: false, error: toApiError(err).userMessage });
    }
  }
}
