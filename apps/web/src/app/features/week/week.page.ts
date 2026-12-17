import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { NOW } from '../../core/time/now';
import { AuthService } from '../../core/auth/auth.service';
import {
  addDays,
  formatDateLong,
  formatMinutes,
  isMonday,
  mondayOf,
  todayIso,
} from '../../shared/dates';
import { ProjectsStore } from '../../stores/projects.store';
import { WeekStore } from '../../stores/week.store';
import { toApiError } from '../../core/api/api-error';
import { signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'app-week-page',
  imports: [RouterLink, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page">
      <header class="row head">
        <h1>Week of {{ title() }}</h1>
        <span class="spacer"></span>
        <a class="btn small" [routerLink]="['/week', prev()]" aria-label="Previous week">‹</a>
        <a class="btn small" [routerLink]="['/week', thisWeek()]">This week</a>
        <a class="btn small" [routerLink]="['/week', next()]" aria-label="Next week">›</a>
      </header>

      @if (!valid()) {
        <div class="empty" role="alert" data-testid="week-invalid">
          <p>“{{ weekStart() }}” is not a Monday.</p>
          <a class="btn" [routerLink]="['/week', thisWeek()]">Go to this week</a>
        </div>
      } @else {
        @if (store.error(); as error) {
          <div class="alert error" role="alert">
            Could not load the week: {{ error.userMessage }}
            <button class="btn small" type="button" (click)="reload()">Retry</button>
          </div>
        }
        @if (store.summary(); as summary) {
          <section class="card" aria-label="Total">
            <div class="row">
              <strong class="mono" data-testid="week-total"
                >{{ fmt(summary.totalMinutes) }} h</strong
              >
              <span class="muted"> of {{ fmt(summary.targetMinutes) }} h target </span>
              <span class="spacer"></span>
              @if (editingTarget()) {
                <label class="sr-only" for="target-hours">Weekly target in hours</label>
                <input
                  id="target-hours"
                  type="number"
                  min="0"
                  max="168"
                  step="0.25"
                  [ngModel]="targetHours()"
                  (ngModelChange)="targetHours.set($event)"
                />
                <button class="btn small primary" type="button" (click)="saveTarget()">Save</button>
                <button class="btn small" type="button" (click)="editingTarget.set(false)">
                  Cancel
                </button>
              } @else {
                <button
                  class="btn small"
                  type="button"
                  (click)="startEditTarget(summary.targetMinutes)"
                >
                  Change target
                </button>
              }
            </div>
            <div
              class="bar"
              role="progressbar"
              aria-label="Progress against weekly target"
              aria-valuemin="0"
              aria-valuemax="100"
              [attr.aria-valuenow]="percent(summary.totalMinutes, summary.targetMinutes)"
            >
              <span [style.width.%]="percent(summary.totalMinutes, summary.targetMinutes)"></span>
            </div>
            @if (targetError(); as message) {
              <div class="field-error" role="alert">{{ message }}</div>
            }
          </section>

          @if (summary.totalMinutes === 0) {
            <p class="empty" data-testid="week-empty">Nothing booked this week yet.</p>
          }

          <section aria-labelledby="by-day">
            <h2 id="by-day">By day</h2>
            <ul class="list">
              @for (day of summary.days; track day.date) {
                <li>
                  <a [routerLink]="['/day', day.date]">{{ short(day.date) }}</a>
                  <span class="spacer"></span>
                  <span class="mono">{{ fmt(day.totalMinutes) }} h</span>
                </li>
              }
            </ul>
          </section>

          <section aria-labelledby="by-project">
            <h2 id="by-project">By project</h2>
            @if (summary.byProject.length === 0) {
              <p class="muted">No projects booked.</p>
            } @else {
              <ul class="list">
                @for (item of summary.byProject; track item.projectId) {
                  <li>
                    <span class="swatch" [style.background]="color(item.projectId)"></span>
                    {{ name(item.projectId) }}
                    <span class="spacer"></span>
                    <span class="muted">{{ percent(item.minutes, summary.totalMinutes) }}%</span>
                    <span class="mono">{{ fmt(item.minutes) }} h</span>
                  </li>
                }
              </ul>
            }
          </section>
        } @else if (store.loading()) {
          <p class="muted" role="status">Loading…</p>
        }
      }
    </main>
  `,
  styles: `
    .head h1 {
      margin: 0;
    }
    .bar {
      height: 0.6rem;
      margin-top: var(--space-2);
      background: var(--color-border);
      border-radius: 999px;
      overflow: hidden;
      span {
        display: block;
        height: 100%;
        background: var(--color-accent);
      }
    }
    .list {
      list-style: none;
      padding: 0;
      li {
        display: flex;
        gap: var(--space-2);
        align-items: center;
        padding: var(--space-2) 0;
        border-bottom: 1px solid var(--color-border);
      }
    }
  `,
})
export class WeekPage {
  protected readonly store = inject(WeekStore);
  private readonly projects = inject(ProjectsStore);
  private readonly auth = inject(AuthService);
  private readonly now = inject(NOW);

  readonly weekStart = input<string>();

  protected readonly valid = computed(() => {
    const value = this.weekStart();
    return !!value && isMonday(value);
  });
  protected readonly title = computed(() => formatDateLong(this.valid() ? this.weekStart()! : ''));
  protected readonly prev = computed(() => addDays(this.anchor(), -7));
  protected readonly next = computed(() => addDays(this.anchor(), 7));
  private readonly anchor = computed(() => (this.valid() ? this.weekStart()! : this.thisWeek()));

  protected readonly editingTarget = signal(false);
  protected readonly targetHours = signal(40);
  protected readonly targetError = signal<string | null>(null);

  constructor() {
    effect(() => {
      const start = this.weekStart();
      if (!start || !this.valid()) return;
      untracked(() => void this.store.load(start));
    });
  }

  protected thisWeek(): string {
    return mondayOf(todayIso(this.now()));
  }

  protected reload(): void {
    const start = this.weekStart();
    if (start) void this.store.load(start);
  }

  protected fmt(minutes: number): string {
    return formatMinutes(minutes);
  }

  protected short(date: string): string {
    return formatDateLong(date);
  }

  protected percent(minutes: number, total: number): number {
    return total > 0 ? Math.min(100, Math.round((minutes / total) * 100)) : 0;
  }

  protected name(projectId: string): string {
    return this.projects.get(projectId)?.name ?? 'Unknown project';
  }

  protected color(projectId: string): string {
    return this.projects.get(projectId)?.color ?? 'var(--color-text-muted)';
  }

  protected startEditTarget(minutes: number): void {
    this.targetHours.set(minutes / 60);
    this.targetError.set(null);
    this.editingTarget.set(true);
  }

  protected async saveTarget(): Promise<void> {
    const raw: unknown = this.targetHours();
    const hours = raw === null || raw === '' ? Number.NaN : Number(raw);
    const minutes = Math.round((hours * 60) / 15) * 15;
    if (!Number.isFinite(minutes) || minutes < 0 || minutes > 10080) {
      this.targetError.set('Enter a target between 0 and 168 hours.');
      return;
    }
    try {
      await this.auth.updateProfile({ weeklyTargetMinutes: minutes });
      this.editingTarget.set(false);
      this.reload();
    } catch (error) {
      this.targetError.set(toApiError(error).userMessage);
    }
  }
}
