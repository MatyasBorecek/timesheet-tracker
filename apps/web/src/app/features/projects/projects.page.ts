import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { startWith } from 'rxjs';
import { toApiError } from '../../core/api/api-error';
import { Project } from '../../core/api/generated';
import { NOW } from '../../core/time/now';
import { formatMinutes, mondayOf, todayIso } from '../../shared/dates';
import { applyServerErrors, focusFirstInvalid, serverError } from '../../shared/form-errors';
import {
  PROJECT_PALETTE,
  PROJECT_PALETTE_NAMES,
  ProjectColorVars,
  paletteIndex,
  projectColorVars,
} from '../../shared/project-color';
import { IconComponent } from '../../shared/ui/icon.component';
import { ToastService } from '../../shared/ui/toast.service';
import { ProjectsStore } from '../../stores/projects.store';
import { WeekStore } from '../../stores/week.store';

const HEX = /^#[0-9A-Fa-f]{6}$/;

interface Swatch {
  readonly hex: string;
  readonly name: string;
  readonly vars: ProjectColorVars;
}

interface ProjectCard {
  readonly project: Project;
  readonly vars: ProjectColorVars;
  readonly initial: string;
  /** "H:MM" booked this week, or `null` while the week is unknown. */
  readonly week: string | null;
  /** Seven bar heights (percent), Monday first. */
  readonly spark: readonly number[];
}

@Component({
  selector: 'app-projects-page',
  imports: [ReactiveFormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './projects.page.html',
  styleUrl: './projects.page.scss',
})
export class ProjectsPage {
  protected readonly store = inject(ProjectsStore);
  private readonly week = inject(WeekStore);
  private readonly toast = inject(ToastService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly nameInput = viewChild.required<ElementRef<HTMLInputElement>>('nameInput');

  protected readonly swatches: readonly Swatch[] = PROJECT_PALETTE.map((hex, i) => ({
    hex,
    name: PROJECT_PALETTE_NAMES[i],
    vars: projectColorVars(hex),
  }));

  protected readonly showArchived = signal(false);
  protected readonly editingId = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly formError = signal<string | null>(null);

  protected readonly form = this.fb.group({
    name: ['', [Validators.required, Validators.maxLength(80)]],
    clientName: ['', Validators.maxLength(80)],
    color: [this.freeColor(), [Validators.required, Validators.pattern(HEX)]],
  });

  private readonly formValue = toSignal(
    this.form.valueChanges.pipe(startWith(this.form.getRawValue())),
    { requireSync: true },
  );

  /** Palette index of the chosen colour, `-1` for a custom one. */
  protected readonly colorIndex = computed(() => paletteIndex(this.formValue().color ?? ''));
  protected readonly preview = computed(() => {
    const { name, color } = this.formValue();
    return {
      name: name?.trim() || 'Project name',
      vars: projectColorVars(HEX.test(color ?? '') ? color : null),
    };
  });

  /** Projects arrive after the form is built: keep an untouched colour on a free one. */
  private readonly syncFreeColor = effect(() => {
    const color = this.freeColor();
    untracked(() => {
      const control = this.form.controls.color;
      if (control.pristine && this.editingId() === null) control.setValue(color);
    });
  });

  protected readonly visible = computed(() =>
    this.showArchived() ? this.store.items() : this.store.active(),
  );
  protected readonly hasArchived = computed(() => this.store.items().some((p) => p.archived));

  protected readonly cards = computed<ProjectCard[]>(() => {
    const summary = this.week.summary();
    const thisWeek = summary?.weekStart === this.weekStart ? summary : null;
    return this.visible().map((project) => {
      const perDay = (thisWeek?.days ?? []).map(
        (day) => day.byProject.find((item) => item.projectId === project.id)?.minutes ?? 0,
      );
      const total = thisWeek?.byProject.find((item) => item.projectId === project.id)?.minutes;
      const max = Math.max(...perDay, 1);
      return {
        project,
        vars: projectColorVars(project.color),
        initial: project.name.trim().charAt(0).toUpperCase(),
        week: thisWeek ? formatMinutes(total ?? 0) : null,
        spark: perDay.length ? perDay.map((m) => (m ? Math.max(8, (m / max) * 100) : 0)) : [],
      };
    });
  });

  private readonly weekStart = mondayOf(todayIso(inject(NOW)()));

  constructor() {
    void this.week.load(this.weekStart);
  }

  protected nameError(): string {
    const control = this.form.controls.name;
    return (
      serverError(control) ?? (control.hasError('required') ? 'Enter a name.' : 'Name is too long.')
    );
  }

  protected toggleArchived(event: Event): void {
    this.showArchived.set((event.target as HTMLInputElement).checked);
  }

  protected pickColor(hex: string): void {
    this.form.controls.color.setValue(hex);
    this.form.controls.color.markAsDirty();
  }

  /** Radio-group keys: arrows move and select, Home/End jump. */
  protected swatchKey(event: KeyboardEvent, index: number): void {
    const n = this.swatches.length;
    const next =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? (index + 1) % n
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? (index - 1 + n) % n
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? n - 1
              : null;
    if (next === null) return;
    event.preventDefault();
    this.pickColor(this.swatches[next].hex);
    this.host.nativeElement.querySelectorAll<HTMLButtonElement>('.swatches button')[next]?.focus();
  }

  /** Roving tab stop: the checked swatch, or the first when the colour is custom. */
  protected swatchTabIndex(index: number): number {
    const checked = this.colorIndex();
    return index === (checked >= 0 ? checked : 0) ? 0 : -1;
  }

  protected startCreate(): void {
    if (this.editingId()) this.cancelEdit();
    this.focusName();
  }

  protected edit(project: Project): void {
    this.editingId.set(project.id);
    this.form.reset({
      name: project.name,
      clientName: project.clientName ?? '',
      color: project.color,
    });
    this.formError.set(null);
    this.focusName();
  }

  protected cancelEdit(): void {
    this.editingId.set(null);
    this.form.reset({ name: '', clientName: '', color: this.freeColor() });
    this.formError.set(null);
  }

  protected async submit(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      focusFirstInvalid(this.form, this.host.nativeElement);
      return;
    }
    const { name, clientName, color } = this.form.getRawValue();
    const client = clientName.trim();
    const trimmed = name.trim();
    this.busy.set(true);
    this.formError.set(null);
    try {
      const id = this.editingId();
      if (id) {
        await this.store.update(id, { name: trimmed, color, clientName: client || null });
        this.toast.success(`“${trimmed}” saved`);
      } else {
        await this.store.create({
          name: trimmed,
          color,
          ...(client ? { clientName: client } : {}),
        });
        this.toast.success(`“${trimmed}” created`);
      }
      this.cancelEdit();
    } catch (error) {
      const apiError = toApiError(error);
      if (apiError.hasCode('PROJECT_NAME_TAKEN')) {
        this.form.controls.name.setErrors({ server: 'A project with this name already exists.' });
        this.form.controls.name.markAsTouched();
      } else {
        this.formError.set(applyServerErrors(this.form, apiError));
      }
    } finally {
      this.busy.set(false);
    }
  }

  protected async toggleArchive(project: Project): Promise<void> {
    const archive = !project.archived;
    try {
      await this.store.archive(project.id, archive);
      if (archive) {
        if (this.editingId() === project.id) this.cancelEdit();
        this.toast.success(`“${project.name}” archived`, {
          label: 'Undo',
          run: () => void this.toggleArchive({ ...project, archived: true }),
        });
      } else {
        this.toast.success(`“${project.name}” restored`);
      }
    } catch (error) {
      this.toast.error(error, archive ? 'Couldn’t archive the project.' : 'Couldn’t restore it.');
    }
  }

  protected async remove(project: Project): Promise<void> {
    try {
      await this.store.remove(project.id);
      if (this.editingId() === project.id) this.cancelEdit();
      this.toast.success(`“${project.name}” deleted`);
    } catch (error) {
      const apiError = toApiError(error);
      if (apiError.hasCode('PROJECT_HAS_ENTRIES')) {
        this.toast.warn(
          `“${project.name}” has booked time and cannot be deleted. Archive it instead to hide it from new bookings.`,
          { label: 'Archive', run: () => void this.toggleArchive(project) },
        );
      } else {
        this.toast.error(apiError, 'Couldn’t delete the project.');
      }
    }
  }

  /** First palette colour no active project uses yet (falls back to the first). */
  private freeColor(): string {
    const used = new Set(this.store.active().map((p) => p.color.toUpperCase()));
    return PROJECT_PALETTE.find((hex) => !used.has(hex)) ?? PROJECT_PALETTE[0];
  }

  private focusName(): void {
    const input = this.nameInput().nativeElement;
    input.focus();
    input.scrollIntoView?.({ block: 'center' });
  }
}
