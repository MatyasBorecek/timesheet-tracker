import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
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
import { IconComponent } from '../../shared/ui/icon.component';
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
  imports: [ReactiveFormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form
      class="card editor"
      [formGroup]="form"
      (ngSubmit)="save()"
      aria-label="Edit entry"
      novalidate
    >
      <div class="card-h">
        <span class="eyebrow">Edit entry</span>
        <button
          class="st-btn sm icon ghost"
          type="button"
          aria-label="Close editor"
          (click)="closed.emit()"
        >
          <app-icon name="x" />
        </button>
      </div>
      <div class="field">
        <label for="ed-project">Project</label>
        <select id="ed-project" class="st-select" formControlName="projectId">
          @for (project of projectChoices(); track project.id) {
            <option [value]="project.id">{{ project.name }}</option>
          }
        </select>
      </div>
      <div class="times">
        <div class="field">
          <label for="ed-start">Start</label>
          <select id="ed-start" class="st-select num" formControlName="start">
            @for (option of startOptions; track option.minute) {
              <option [ngValue]="option.minute">{{ option.label }}</option>
            }
          </select>
        </div>
        <div class="field">
          <label for="ed-end">End</label>
          <select id="ed-end" class="st-select num" formControlName="end">
            @for (option of endOptions; track option.minute) {
              <option [ngValue]="option.minute">{{ option.label }}</option>
            }
          </select>
        </div>
      </div>
      <div class="field">
        <label for="ed-note">Note</label>
        <input id="ed-note" class="st-input" type="text" formControlName="note" maxlength="500" />
        @if (form.controls.note.errors?.['server']; as message) {
          <span class="err field-error">{{ message }}</span>
        }
      </div>
      @if (timeError(); as message) {
        <div class="err field-error" role="alert">{{ message }}</div>
      }
      @if (formError(); as message) {
        <div class="err" role="alert">{{ message }}</div>
      }
      <div class="actions">
        <button class="st-btn sm primary" type="submit" [disabled]="busy() || pending()">
          <app-icon name="check" /> Save
        </button>
        <button class="st-btn sm ghost" type="button" (click)="closed.emit()">Cancel</button>
        <button
          class="st-btn sm danger-o"
          type="button"
          [disabled]="busy() || pending()"
          (click)="remove()"
        >
          <app-icon name="trash" /> Delete
        </button>
        @if (pending()) {
          <span class="help">Saving…</span>
        }
      </div>
    </form>
  `,
  styles: `
    .editor {
      display: grid;
      gap: 14px;
    }
    .card-h {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .times {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .actions .danger-o {
      margin-left: auto;
    }
  `,
})
export class EntryEditorComponent {
  private readonly entries = inject(EntriesStore);
  private readonly projects = inject(ProjectsStore);
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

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
    // Realtime echoes replace the entry object; only reset when another entry is shown or nothing
    // was typed yet, so an echo of our own write never wipes the user's input.
    let shownId: string | null = null;
    effect(() => {
      const entry = this.entry();
      untracked(() => {
        if (entry.id === shownId && this.form.dirty) {
          this.syncPristine(entry);
          return;
        }
        const isNew = entry.id !== shownId;
        shownId = entry.id;
        this.form.reset({
          projectId: entry.projectId,
          start: entry.startMinute,
          end: entry.startMinute + entry.durationMinutes,
          note: entry.note ?? '',
        });
        this.formError.set(null);
        this.timeError.set(null);
        if (isNew) afterNextRender(() => this.reveal(), { injector: this.injector });
      });
    });
  }

  /**
   * A newly shown entry: bring the editor into view (on phones it sits below the grid) and move
   * focus to its first field, so keyboard and screen-reader users land in it.
   */
  private reveal(): void {
    const first = this.host.nativeElement.querySelector<HTMLElement>('#ed-project');
    first?.scrollIntoView?.({ block: 'nearest' });
    first?.focus({ preventScroll: true });
  }

  /** Same entry changed elsewhere while the user is typing: take over the untouched fields. */
  private syncPristine(entry: TimeEntry): void {
    const c = this.form.controls;
    if (c.projectId.pristine) c.projectId.setValue(entry.projectId);
    if (c.start.pristine && c.end.pristine) {
      c.start.setValue(entry.startMinute);
      c.end.setValue(entry.startMinute + entry.durationMinutes);
    }
    if (c.note.pristine) c.note.setValue(entry.note ?? '');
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
