import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { toApiError } from '../../core/api/api-error';
import { ProjectsStore } from '../../stores/projects.store';
import { TimerStore } from '../../stores/timer.store';
import { formatClock } from '../../shared/dates';

/** Global timer control: always visible, works from every screen. */
@Component({
  selector: 'app-timer-dock',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="dock" aria-label="Timer">
      @if (timer.running()) {
        <span class="mono clock" role="timer" aria-live="off">{{ clock() }}</span>
        <label class="sr-only" for="dock-project">Timer project</label>
        <select
          id="dock-project"
          [ngModel]="timer.state().projectId"
          (ngModelChange)="changeProject($event)"
          [disabled]="timer.busy()"
        >
          @for (project of projectChoices(); track project.id) {
            <option [value]="project.id">{{ project.name }}</option>
          }
        </select>
        <label class="sr-only" for="dock-note">Timer note</label>
        <input
          id="dock-note"
          class="note"
          placeholder="Note"
          maxlength="500"
          [ngModel]="timer.state().note ?? ''"
          (change)="changeNote($event)"
          [ngModelOptions]="{ standalone: true }"
        />
        <button class="btn primary" type="button" (click)="stop()" [disabled]="timer.busy()">
          Stop
        </button>
        <button class="btn danger" type="button" (click)="discard()" [disabled]="timer.busy()">
          Discard
        </button>
      } @else {
        <label class="sr-only" for="dock-project">Project</label>
        <select id="dock-project" [(ngModel)]="selectedProject" [disabled]="timer.busy()">
          <option value="">Choose project…</option>
          @for (project of projects.active(); track project.id) {
            <option [value]="project.id">{{ project.name }}</option>
          }
        </select>
        <label class="sr-only" for="dock-note">Note</label>
        <input
          id="dock-note"
          class="note"
          placeholder="What are you working on?"
          maxlength="500"
          [(ngModel)]="note"
        />
        <button
          class="btn primary"
          type="button"
          (click)="start()"
          [disabled]="timer.busy() || !selectedProject()"
        >
          Start
        </button>
      }
      @if (message(); as text) {
        <span class="msg" [class.fail]="failed()" role="status">{{ text }}</span>
      }
    </section>
  `,
  styles: `
    .dock {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      padding: var(--space-2) var(--space-4);
      background: var(--color-surface-muted);
      border-bottom: 1px solid var(--color-border);
    }
    .clock {
      font-size: 1.25rem;
      min-width: 5.5rem;
    }
    .note {
      flex: 1;
    }
    .msg.fail {
      color: var(--color-danger);
    }
  `,
})
export class TimerDockComponent {
  protected readonly timer = inject(TimerStore);
  protected readonly projects = inject(ProjectsStore);

  protected readonly selectedProject = signal('');
  protected readonly note = signal('');
  protected readonly message = signal<string | null>(null);
  protected readonly failed = signal(false);

  protected readonly clock = computed(() => formatClock(this.timer.elapsedSeconds()));
  /** Active projects plus the running timer's project even if it was archived since. */
  protected readonly projectChoices = computed(() => {
    const running = this.timer.state().projectId;
    return this.projects.items().filter((p) => !p.archived || p.id === running);
  });

  protected start(): Promise<void> {
    return this.act(async () => {
      await this.timer.start(this.selectedProject(), this.note());
      this.note.set('');
      this.message.set(null);
    });
  }

  protected stop(): Promise<void> {
    return this.act(async () => {
      const { entries } = await this.timer.stop();
      this.message.set(
        entries.length === 0
          ? 'Nothing booked: that time is already booked.'
          : `Booked ${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}.`,
      );
    });
  }

  protected discard(): Promise<void> {
    return this.act(async () => {
      await this.timer.discard();
      this.message.set('Timer discarded.');
    });
  }

  protected changeProject(projectId: string): Promise<void> {
    return this.act(() => this.timer.update({ projectId }));
  }

  protected changeNote(event: Event): Promise<void> {
    const note = (event.target as HTMLInputElement).value;
    return this.act(() => this.timer.update({ note }));
  }

  private async act(action: () => Promise<void>): Promise<void> {
    this.failed.set(false);
    try {
      await action();
    } catch (error) {
      this.failed.set(true);
      this.message.set(toApiError(error).userMessage);
    }
  }
}
