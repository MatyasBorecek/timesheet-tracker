import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { toApiError } from '../../core/api/api-error';
import { formatClock, formatDuration, minuteToTime } from '../../shared/dates';
import { projectColorVars } from '../../shared/project-color';
import { Announcer } from '../../shared/ui/announcer.service';
import { IconComponent } from '../../shared/ui/icon.component';
import { ToastService } from '../../shared/ui/toast.service';
import { EntriesStore } from '../../stores/entries.store';
import { ProjectsStore } from '../../stores/projects.store';
import { TimerStore } from '../../stores/timer.store';

/** Codes where the store already reloaded the server's state, so retrying makes no sense. */
const STATE_CONFLICTS = ['TIMER_ALREADY_RUNNING', 'TIMER_NOT_RUNNING'] as const;

/**
 * Global timer control, floating above the tab bar / at the bottom of the content. Mirrors the
 * TimerStore, which the realtime hub and other tabs keep in sync.
 */
@Component({
  selector: 'app-timer-dock',
  imports: [FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="dockwrap">
      @if (message(); as text) {
        <p class="msg fail dock-msg" role="alert">
          <app-icon name="alert" [size]="16" />
          <span>{{ text }}</span>
          @if (retry()) {
            <button class="st-btn sm ghost" type="button" (click)="runRetry()">Retry</button>
          }
          <button class="st-btn sm ghost icon" type="button" aria-label="Dismiss" (click)="clear()">
            <app-icon name="x" [size]="16" />
          </button>
        </p>
      }
      <section
        class="dock"
        aria-label="Timer"
        [attr.data-running]="timer.running()"
        [attr.aria-busy]="timer.busy()"
      >
        <i class="pulse" aria-hidden="true"></i>
        @if (timer.running()) {
          <div class="who">
            <div class="l1">
              <i [style]="runningColor()" aria-hidden="true"></i>
              <label class="sr" for="dock-project">Timer project</label>
              <select
                #runProject
                id="dock-project"
                class="proj-edit"
                (change)="changeProject(runProject)"
                [disabled]="timer.busy()"
              >
                @for (project of projectChoices(); track project.id) {
                  <option [value]="project.id" [selected]="project.id === timer.state().projectId">
                    {{ project.name }}{{ project.clientName ? ' · ' + project.clientName : '' }}
                  </option>
                }
              </select>
              @if (booking(); as text) {
                <span class="bk" data-testid="timer-booking">{{ text }}</span>
              }
            </div>
            <div class="l2">
              <label class="sr" for="dock-note">Timer note</label>
              <input
                id="dock-note"
                class="note-edit"
                placeholder="Add a note…"
                maxlength="500"
                autocomplete="off"
                [ngModel]="timer.state().note ?? ''"
                (change)="changeNote($event)"
                [ngModelOptions]="{ standalone: true }"
              />
            </div>
          </div>
          <div class="clock" role="timer" aria-live="off" [attr.aria-label]="'Elapsed ' + clock()">
            @for (ch of digits(); track $index + ':' + ch) {
              @if (ch === ':') {
                <span class="c">:</span>
              } @else {
                <span class="d" [class.s]="$index > 5" [class.tick]="$index > 5">{{ ch }}</span>
              }
            }
          </div>
          <div class="actions">
            <button
              class="st-btn ghost icon"
              type="button"
              title="Discard timer"
              (click)="discard()"
              [disabled]="timer.busy()"
            >
              <app-icon name="trash" [size]="18" /><span class="sr">Discard</span>
            </button>
            <button
              class="st-btn danger lg"
              type="button"
              (click)="stop()"
              [disabled]="timer.busy()"
            >
              <app-icon name="stop" [size]="16" />Stop
            </button>
          </div>
          <i class="tail" aria-hidden="true"></i>
        } @else {
          <div class="sel">
            <label class="sr" for="dock-project">Project</label>
            <select
              id="dock-project"
              class="st-select"
              [ngModel]="startProject()"
              (ngModelChange)="selectedProject.set($event)"
              [disabled]="timer.busy()"
            >
              <option value="">Choose project…</option>
              @for (project of projects.active(); track project.id) {
                <option [value]="project.id">{{ project.name }}</option>
              }
            </select>
          </div>
          <div class="note">
            <label class="sr" for="dock-note">Note</label>
            <input
              id="dock-note"
              class="st-input"
              placeholder="What are you working on?"
              maxlength="500"
              autocomplete="off"
              [(ngModel)]="note"
              (keydown.enter)="startFromNote()"
            />
          </div>
          <div class="clock" aria-hidden="true">
            <span class="d">0</span><span class="d">0</span><span class="c">:</span
            ><span class="d">0</span><span class="d">0</span><span class="c">:</span
            ><span class="d s">0</span><span class="d s">0</span>
          </div>
          <div class="actions">
            <button
              class="st-btn live lg"
              type="button"
              (click)="start()"
              [disabled]="timer.busy() || !startProject()"
            >
              <app-icon name="play" [size]="16" />Start
            </button>
          </div>
        }
      </section>
    </div>
  `,
})
export class TimerDockComponent {
  protected readonly timer = inject(TimerStore);
  protected readonly projects = inject(ProjectsStore);
  private readonly toasts = inject(ToastService);
  private readonly announcer = inject(Announcer);
  private readonly entries = inject(EntriesStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  protected readonly selectedProject = signal('');
  protected readonly note = signal('');
  protected readonly message = signal<string | null>(null);
  protected readonly retry = signal<(() => Promise<void>) | null>(null);
  /** The project used last, so `t` can restart without picking one again. */
  private readonly lastProject = signal('');

  /** The picked project while it is still active (archiving it elsewhere clears the pick). */
  protected readonly startProject = computed(() => {
    const id = this.selectedProject();
    return this.projects.active().some((p) => p.id === id) ? id : '';
  });

  protected readonly clock = computed(() => formatClock(this.timer.elapsedSeconds()));
  protected readonly digits = computed(() => this.clock().split(''));

  /** Active projects plus the running timer's project even if it was archived since. */
  protected readonly projectChoices = computed(() => {
    const running = this.timer.state().projectId;
    return this.projects.items().filter((p) => !p.archived || p.id === running);
  });

  protected readonly runningColor = computed(() => {
    const id = this.timer.state().projectId;
    return projectColorVars(id ? this.projects.get(id)?.color : null);
  });

  /**
   * "→ books 09:00–10:15 · 1 h 15": the server's rounding rule (start floored to the grid,
   * elapsed rounded to the nearest 15 minutes, at least one slot). Slots already booked are
   * skipped on stop, so this is a preview, not a promise.
   */
  protected readonly booking = computed(() => {
    const { startedAt } = this.timer.state();
    if (!startedAt) return null;
    const started = new Date(startedAt);
    if (Number.isNaN(started.getTime())) return null;
    const start = Math.floor((started.getHours() * 60 + started.getMinutes()) / 15) * 15;
    const elapsed = this.timer.elapsedSeconds() / 60;
    const duration = Math.max(15, Math.floor(elapsed / 15 + 0.5) * 15);
    const end = start + duration;
    const endLabel = minuteToTime(end > 1440 ? end % 1440 : end);
    return `→ books ${minuteToTime(start)}–${endLabel} · ${formatDuration(duration)}`;
  });

  /** Keyboard `t`: stop when running, otherwise start on the chosen or last used project. */
  toggle(): Promise<void> {
    if (this.timer.busy()) return Promise.resolve();
    if (this.timer.running()) return this.stop();
    const active = this.projects.active();
    const usable = (id: string): boolean => !!id && active.some((p) => p.id === id);
    const projectId = [this.selectedProject(), this.lastProject(), active[0]?.id ?? ''].find(
      usable,
    );
    if (!projectId) {
      this.toasts.warn('Create a project before starting the timer.');
      return Promise.resolve();
    }
    this.selectedProject.set(projectId);
    return this.start();
  }

  protected start(): Promise<void> {
    const projectId = this.startProject();
    if (!projectId) return Promise.resolve();
    const refocus = this.keepFocus();
    return this.act(
      async () => {
        await this.timer.start(projectId, this.note());
        refocus();
        this.lastProject.set(projectId);
        this.note.set('');
        this.announcer.say(`Timer started on ${this.projectName(projectId)}.`);
      },
      () => this.start(),
    );
  }

  protected startFromNote(): void {
    if (!this.timer.busy() && this.startProject()) void this.start();
  }

  protected stop(): Promise<void> {
    const refocus = this.keepFocus();
    return this.act(
      async () => {
        const projectId = this.timer.state().projectId;
        const { entries } = await this.timer.stop();
        refocus();
        if (projectId) {
          this.lastProject.set(projectId);
          this.selectedProject.set(projectId);
        }
        if (entries.length === 0) {
          this.toasts.warn('Nothing booked: that time is already booked.');
          return;
        }
        const total = entries.reduce((sum, e) => sum + e.durationMinutes, 0);
        const name = projectId ? this.projectName(projectId) : 'the project';
        this.toasts.success(`Booked ${formatDuration(total)} to ${name}.`, {
          label: 'Undo',
          run: () => void this.unbook(entries.map((e) => e.id)),
        });
      },
      () => this.stop(),
    );
  }

  protected discard(): Promise<void> {
    const refocus = this.keepFocus();
    return this.act(
      async () => {
        await this.timer.discard();
        refocus();
        this.toasts.show('Timer discarded.');
      },
      () => this.discard(),
    );
  }

  protected async changeProject(select: HTMLSelectElement): Promise<void> {
    await this.act(() => this.timer.update({ projectId: select.value }));
    // A failed change leaves the bound state as it was: show the running project again.
    select.value = this.timer.state().projectId ?? '';
  }

  protected changeNote(event: Event): Promise<void> {
    const note = (event.target as HTMLInputElement).value;
    return this.act(() => this.timer.update({ note }));
  }

  protected runRetry(): void {
    const again = this.retry();
    this.clear();
    if (again) void again();
  }

  protected clear(): void {
    this.message.set(null);
    this.retry.set(null);
  }

  /** Undo of a stop: removes the entries it booked (the timer itself stays stopped). */
  private async unbook(ids: readonly string[]): Promise<void> {
    try {
      // Entries outside the range the store holds are still deleted on the server.
      for (const id of ids) await this.entries.remove(id);
      this.announcer.say('Booking undone.');
    } catch (error) {
      this.toasts.error(error);
    }
  }

  /**
   * Start and stop swap the dock's controls, so the focused button disappears. When focus was in
   * the dock, the returned callback moves it to the new main action instead of letting it drop
   * to <body>.
   */
  private keepFocus(): () => void {
    const host = this.host.nativeElement;
    const active = host.ownerDocument.activeElement;
    if (!active || !host.contains(active)) return () => undefined;
    return () =>
      afterNextRender(
        () => {
          const now = host.ownerDocument.activeElement;
          // Focus that already moved anywhere (in the dock or elsewhere) is the user's: keep it.
          if (now && now !== host.ownerDocument.body) return;
          host.querySelector<HTMLElement>('.dock .actions .lg')?.focus();
        },
        { injector: this.injector },
      );
  }

  private projectName(id: string): string {
    return this.projects.get(id)?.name ?? 'the project';
  }

  private async act(action: () => Promise<void>, again?: () => Promise<void>): Promise<void> {
    this.clear();
    try {
      await action();
    } catch (error) {
      const apiError = toApiError(error);
      this.message.set(apiError.userMessage);
      const conflict = STATE_CONFLICTS.some((code) => apiError.hasCode(code));
      this.retry.set(again && !conflict ? again : null);
    }
  }
}
