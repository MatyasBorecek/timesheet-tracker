import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { toApiError } from '../../core/api/api-error';
import { Project } from '../../core/api/generated';
import { applyServerErrors, serverError } from '../../shared/form-errors';
import { ProjectsStore } from '../../stores/projects.store';

const DEFAULT_COLOR = '#3b82f6';

@Component({
  selector: 'app-projects-page',
  imports: [ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page">
      <header class="row">
        <h1>Projects</h1>
        <span class="spacer"></span>
        <label class="row">
          <input type="checkbox" [checked]="showArchived()" (change)="toggleArchived($event)" />
          Show archived
        </label>
      </header>

      @if (store.error(); as error) {
        <div class="alert error" role="alert">
          Could not load projects: {{ error.userMessage }}
          <button class="btn small" type="button" (click)="store.load()">Retry</button>
        </div>
      }
      @if (actionError(); as message) {
        <div class="alert error" role="alert">{{ message }}</div>
      }
      @if (hint(); as message) {
        <div class="alert info" role="status">{{ message }}</div>
      }

      <form class="card" [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <h2>{{ editingId() ? 'Edit project' : 'New project' }}</h2>
        <div class="row">
          <div class="field">
            <label for="p-name">Name</label>
            <input id="p-name" type="text" formControlName="name" maxlength="80" />
            @if (form.controls.name.touched && form.controls.name.invalid) {
              <span class="field-error">{{ nameError() }}</span>
            }
          </div>
          <div class="field">
            <label for="p-client">Client</label>
            <input id="p-client" type="text" formControlName="clientName" maxlength="80" />
          </div>
          <div class="field">
            <label for="p-color">Color</label>
            <input id="p-color" type="color" formControlName="color" />
          </div>
        </div>
        @if (formError(); as message) {
          <div class="alert error" role="alert">{{ message }}</div>
        }
        <div class="row">
          <button class="btn primary" type="submit" [disabled]="busy()">
            {{ editingId() ? 'Save' : 'Add project' }}
          </button>
          @if (editingId()) {
            <button class="btn" type="button" (click)="cancelEdit()">Cancel</button>
          }
        </div>
      </form>

      @if (store.loaded() && visible().length === 0) {
        <p class="empty" data-testid="projects-empty">
          {{
            showArchived()
              ? 'No projects yet.'
              : 'No active projects yet. Add your first one above.'
          }}
        </p>
      }
      <ul class="plist">
        @for (project of visible(); track project.id) {
          <li [class.archived]="project.archived">
            <span class="swatch" [style.background]="project.color"></span>
            <span>
              <strong>{{ project.name }}</strong>
              @if (project.clientName) {
                <span class="muted"> · {{ project.clientName }}</span>
              }
              @if (project.archived) {
                <span class="muted"> (archived)</span>
              }
            </span>
            <span class="spacer"></span>
            <button class="btn small" type="button" (click)="edit(project)">Edit</button>
            <button class="btn small" type="button" (click)="toggleArchive(project)">
              {{ project.archived ? 'Restore' : 'Archive' }}
            </button>
            <button class="btn small danger" type="button" (click)="remove(project)">Delete</button>
          </li>
        }
      </ul>
    </main>
  `,
  styles: `
    .plist {
      list-style: none;
      padding: 0;
      li {
        display: flex;
        gap: var(--space-2);
        align-items: center;
        padding: var(--space-2) 0;
        border-bottom: 1px solid var(--color-border);
      }
      .archived {
        opacity: 0.65;
      }
    }
  `,
})
export class ProjectsPage {
  protected readonly store = inject(ProjectsStore);
  private readonly fb = inject(FormBuilder).nonNullable;

  protected readonly showArchived = signal(false);
  protected readonly editingId = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly actionError = signal<string | null>(null);
  protected readonly hint = signal<string | null>(null);

  protected readonly visible = computed(() =>
    this.showArchived() ? this.store.items() : this.store.active(),
  );

  protected readonly form = this.fb.group({
    name: ['', [Validators.required, Validators.maxLength(80)]],
    clientName: ['', Validators.maxLength(80)],
    color: [DEFAULT_COLOR, Validators.pattern(/^#[0-9A-Fa-f]{6}$/)],
  });

  protected nameError(): string {
    const control = this.form.controls.name;
    return (
      serverError(control) ?? (control.hasError('required') ? 'Enter a name.' : 'Name is too long.')
    );
  }

  protected toggleArchived(event: Event): void {
    this.showArchived.set((event.target as HTMLInputElement).checked);
  }

  protected edit(project: Project): void {
    this.editingId.set(project.id);
    this.form.reset({
      name: project.name,
      clientName: project.clientName ?? '',
      color: project.color,
    });
    this.formError.set(null);
  }

  protected cancelEdit(): void {
    this.editingId.set(null);
    this.form.reset({ name: '', clientName: '', color: DEFAULT_COLOR });
    this.formError.set(null);
  }

  protected async submit(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const { name, clientName, color } = this.form.getRawValue();
    const client = clientName.trim();
    this.busy.set(true);
    this.formError.set(null);
    this.hint.set(null);
    try {
      const id = this.editingId();
      if (id) {
        await this.store.update(id, { name: name.trim(), color, clientName: client || null });
      } else {
        await this.store.create({
          name: name.trim(),
          color,
          ...(client ? { clientName: client } : {}),
        });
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
    this.actionError.set(null);
    try {
      await this.store.archive(project.id, !project.archived);
    } catch (error) {
      this.actionError.set(toApiError(error).userMessage);
    }
  }

  protected async remove(project: Project): Promise<void> {
    this.actionError.set(null);
    this.hint.set(null);
    try {
      await this.store.remove(project.id);
      if (this.editingId() === project.id) this.cancelEdit();
    } catch (error) {
      const apiError = toApiError(error);
      if (apiError.hasCode('PROJECT_HAS_ENTRIES')) {
        this.hint.set(
          `“${project.name}” has booked time and cannot be deleted. Archive it instead to hide it from new bookings.`,
        );
      } else {
        this.actionError.set(apiError.userMessage);
      }
    }
  }
}
