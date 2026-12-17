import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { toApiError } from '../../core/api/api-error';
import { TimeEntry } from '../../core/api/generated';
import { minuteToTime } from '../../shared/dates';
import { applyServerErrors } from '../../shared/form-errors';
import {
  MINUTES_PER_DAY,
  SLOT_MINUTES,
  findOverlap,
  rangeBetween,
} from '../../shared/grid/grid-math';
import { EntriesStore } from '../../stores/entries.store';
import { ProjectsStore } from '../../stores/projects.store';

interface TimeOption {
  readonly minute: number;
  readonly label: string;
}

const optionsFrom = (first: number): TimeOption[] => {
  const options: TimeOption[] = [];
  for (let minute = first; minute <= MINUTES_PER_DAY; minute += SLOT_MINUTES) {
    options.push({ minute, label: minuteToTime(minute) });
  }
  return options;
};

/** Inline editor for one entry: project, start, end, note; save or delete. */
@Component({
  selector: 'app-entry-editor',
  imports: [ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form
      class="card editor"
      [formGroup]="form"
      (ngSubmit)="save()"
      aria-label="Edit entry"
      novalidate
    >
      <div class="row">
        <div class="field">
          <label for="ed-project">Project</label>
          <select id="ed-project" formControlName="projectId">
            @for (project of projectChoices(); track project.id) {
              <option [value]="project.id">{{ project.name }}</option>
            }
          </select>
        </div>
        <div class="field">
          <label for="ed-start">Start</label>
          <select id="ed-start" formControlName="start">
            @for (option of startOptions; track option.minute) {
              <option [ngValue]="option.minute">{{ option.label }}</option>
            }
          </select>
        </div>
        <div class="field">
          <label for="ed-end">End</label>
          <select id="ed-end" formControlName="end">
            @for (option of endOptions; track option.minute) {
              <option [ngValue]="option.minute">{{ option.label }}</option>
            }
          </select>
        </div>
      </div>
      <div class="field">
        <label for="ed-note">Note</label>
        <input id="ed-note" type="text" formControlName="note" maxlength="500" />
        @if (form.controls.note.errors?.['server']; as message) {
          <span class="field-error">{{ message }}</span>
        }
      </div>
      @if (timeError(); as message) {
        <div class="field-error" role="alert">{{ message }}</div>
      }
      @if (formError(); as message) {
        <div class="alert error" role="alert">{{ message }}</div>
      }
      <div class="row">
        <button class="btn primary" type="submit" [disabled]="busy() || pending()">Save</button>
        <button
          class="btn danger"
          type="button"
          [disabled]="busy() || pending()"
          (click)="remove()"
        >
          Delete
        </button>
        <button class="btn" type="button" (click)="closed.emit()">Cancel</button>
        @if (pending()) {
          <span class="muted">Saving…</span>
        }
      </div>
    </form>
  `,
  styles: `
    .editor {
      margin-bottom: var(--space-3);
    }
  `,
})
export class EntryEditorComponent {
  private readonly entries = inject(EntriesStore);
  private readonly projects = inject(ProjectsStore);
  private readonly fb = inject(FormBuilder).nonNullable;

  readonly entry = input.required<TimeEntry>();
  readonly closed = output<void>();

  protected readonly startOptions = optionsFrom(0).filter((o) => o.minute < MINUTES_PER_DAY);
  protected readonly endOptions = optionsFrom(SLOT_MINUTES);
  protected readonly busy = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly timeError = signal<string | null>(null);
  protected readonly pending = computed(() => this.entry().id.startsWith('tmp-'));

  /** Active projects plus the entry's own (possibly archived) project. */
  protected readonly projectChoices = computed(() => {
    const own = this.projects.get(this.entry().projectId);
    const active = this.projects.active();
    return own && !active.some((p) => p.id === own.id) ? [own, ...active] : active;
  });

  protected readonly form = this.fb.group({
    projectId: ['', Validators.required],
    start: [0],
    end: [SLOT_MINUTES],
    note: ['', Validators.maxLength(500)],
  });

  constructor() {
    effect(() => {
      const entry = this.entry();
      untracked(() => {
        this.form.reset({
          projectId: entry.projectId,
          start: entry.startMinute,
          end: entry.startMinute + entry.durationMinutes,
          note: entry.note ?? '',
        });
        this.formError.set(null);
        this.timeError.set(null);
      });
    });
  }

  protected async save(): Promise<void> {
    const entry = this.entry();
    const { projectId, start, end, note } = this.form.getRawValue();
    this.timeError.set(null);
    this.formError.set(null);
    if (end <= start) {
      this.timeError.set('End must be after start.');
      return;
    }
    const range = rangeBetween(start / SLOT_MINUTES, end / SLOT_MINUTES - 1);
    const others = this.entries.forDate(entry.date).filter((e) => e.id !== entry.id);
    if (findOverlap(range, others)) {
      this.timeError.set('This overlaps another entry on the same day.');
      return;
    }
    this.busy.set(true);
    try {
      await this.entries.update(entry.id, {
        projectId,
        startMinute: start,
        durationMinutes: end - start,
        note: note.trim(),
      });
      this.closed.emit();
    } catch (error) {
      this.formError.set(applyServerErrors(this.form, toApiError(error)));
    } finally {
      this.busy.set(false);
    }
  }

  protected async remove(): Promise<void> {
    this.busy.set(true);
    this.formError.set(null);
    try {
      await this.entries.remove(this.entry().id);
      this.closed.emit();
    } catch (error) {
      this.formError.set(toApiError(error).userMessage);
    } finally {
      this.busy.set(false);
    }
  }
}
