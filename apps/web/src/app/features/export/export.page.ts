import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiError, toApiError } from '../../core/api/api-error';
import { Api } from '../../core/api/generated';
import { exportEntries$Csv, exportEntries$Json } from '../../core/api/generated/functions';
import { NOW } from '../../core/time/now';
import { daysBetween, isIsoDate, monthRange, todayIso } from '../../shared/dates';
import { DownloadService } from '../../shared/download.service';
import { ProjectsStore } from '../../stores/projects.store';

type Format = 'csv' | 'json';
const MAX_DAYS = 366;

@Component({
  selector: 'app-export-page',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page">
      <h1>Export</h1>
      <form class="card" (ngSubmit)="submit()" novalidate>
        <div class="row">
          <div class="field">
            <label for="x-from">From</label>
            <input
              id="x-from"
              name="from"
              type="date"
              [ngModel]="from()"
              (ngModelChange)="from.set($event)"
            />
          </div>
          <div class="field">
            <label for="x-to">To</label>
            <input
              id="x-to"
              name="to"
              type="date"
              [ngModel]="to()"
              (ngModelChange)="to.set($event)"
            />
          </div>
          <div class="field">
            <label for="x-format">Format</label>
            <select
              id="x-format"
              name="format"
              [ngModel]="format()"
              (ngModelChange)="format.set($event)"
            >
              <option value="csv">CSV</option>
              <option value="json">JSON</option>
            </select>
          </div>
          <div class="field">
            <label for="x-project">Project</label>
            <select
              id="x-project"
              name="project"
              [ngModel]="projectId()"
              (ngModelChange)="projectId.set($event)"
            >
              <option value="">All projects</option>
              @for (project of projects.items(); track project.id) {
                <option [value]="project.id">
                  {{ project.name }}{{ project.archived ? ' (archived)' : '' }}
                </option>
              }
            </select>
          </div>
        </div>
        @if (validation(); as message) {
          <div class="field-error" role="alert">{{ message }}</div>
        }
        @if (error(); as message) {
          <div class="alert error" role="alert">{{ message }}</div>
        }
        @if (done(); as message) {
          <div class="alert info" role="status">{{ message }}</div>
        }
        <button class="btn primary" type="submit" [disabled]="busy() || !!validation()">
          {{ busy() ? 'Exporting…' : 'Download' }}
        </button>
      </form>
    </main>
  `,
})
export class ExportPage {
  protected readonly projects = inject(ProjectsStore);
  private readonly api = inject(Api);
  private readonly download = inject(DownloadService);

  private readonly defaults = monthRange(todayIso(inject(NOW)()));
  protected readonly from = signal(this.defaults.from);
  protected readonly to = signal(this.defaults.to);
  protected readonly format = signal<Format>('csv');
  protected readonly projectId = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly done = signal<string | null>(null);

  protected readonly validation = computed(() => {
    const from = this.from();
    const to = this.to();
    if (!isIsoDate(from) || !isIsoDate(to)) return 'Choose both dates.';
    if (from > to) return '“From” must not be after “To”.';
    if (daysBetween(from, to) + 1 > MAX_DAYS) return `The range may span at most ${MAX_DAYS} days.`;
    return null;
  });

  protected async submit(): Promise<void> {
    if (this.validation() || this.busy()) return;
    const from = this.from();
    const to = this.to();
    const projectId = this.projectId() || undefined;
    this.busy.set(true);
    this.error.set(null);
    this.done.set(null);
    try {
      if (this.format() === 'csv') {
        const text = await this.api.invoke(exportEntries$Csv, {
          from,
          to,
          format: 'csv',
          projectId,
        });
        // The server sends a UTF-8 BOM so Excel detects the encoding; text decoding strips it,
        // so put it back.
        const bom = '\uFEFF';
        this.download.save(
          new Blob([text.startsWith(bom) ? text : bom + text], { type: 'text/csv;charset=utf-8' }),
          `stint-${from}_${to}.csv`,
        );
      } else {
        const data = await this.api.invoke(exportEntries$Json, {
          from,
          to,
          format: 'json',
          projectId,
        });
        this.download.save(
          new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
          `stint-${from}_${to}.json`,
        );
      }
      this.done.set('Export downloaded.');
    } catch (error) {
      const apiError: ApiError = toApiError(error);
      this.error.set(
        apiError.hasCode('RANGE_TOO_LARGE')
          ? `The range may span at most ${MAX_DAYS} days.`
          : apiError.userMessage,
      );
    } finally {
      this.busy.set(false);
    }
  }
}
