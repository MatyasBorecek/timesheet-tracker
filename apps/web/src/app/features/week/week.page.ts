import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { toApiError } from '../../core/api/api-error';
import { DaySummary } from '../../core/api/generated';
import { AuthService } from '../../core/auth/auth.service';
import { NOW } from '../../core/time/now';
import {
  addDays,
  dayOfMonth,
  formatDateLong,
  formatDuration,
  formatMinutes,
  isMonday,
  isoWeekNumber,
  mondayOf,
  todayIso,
  weekdayName,
} from '../../shared/dates';
import { ProjectColorVars, projectColorVars } from '../../shared/project-color';
import { IconComponent } from '../../shared/ui/icon.component';
import { ProjectsStore } from '../../stores/projects.store';
import { WeekStore } from '../../stores/week.store';

/** Radius of the target ring in its 200×200 viewBox. */
const RING_R = 88;
const RING_C = 2 * Math.PI * RING_R;
const LAP_R = RING_R - 14;
const LAP_C = 2 * Math.PI * LAP_R;
const WORKDAYS = 5;

interface DayColumn {
  readonly date: string;
  readonly label: string;
  readonly axis: string;
  readonly total: string;
  readonly isToday: boolean;
  readonly future: boolean;
  readonly value: number;
  readonly index: number;
  readonly tip: string;
  readonly segments: readonly { readonly projectId: string; readonly minutes: number }[];
}

interface ProjectRow {
  readonly projectId: string;
  readonly name: string;
  readonly client: string | null;
  readonly minutes: number;
  readonly total: string;
  readonly percent: number;
}

interface Tile {
  readonly label: string;
  readonly value: string;
  readonly unit: string;
  readonly delta: string;
  readonly tone: 'up' | 'down' | 'muted';
}

@Component({
  selector: 'app-week-page',
  imports: [RouterLink, FormsModule, DecimalPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './week.page.html',
  styleUrl: './week.page.scss',
})
export class WeekPage {
  protected readonly store = inject(WeekStore);
  private readonly projects = inject(ProjectsStore);
  private readonly auth = inject(AuthService);
  private readonly now = inject(NOW);

  readonly weekStart = input<string>();

  protected readonly ring = { r: RING_R, c: RING_C, lapR: LAP_R, lapC: LAP_C };
  protected readonly ticks = Array.from({ length: WORKDAYS }, (_, i) => {
    const a = (i / WORKDAYS) * 2 * Math.PI;
    const point = (r: number): [number, number] => [100 + Math.cos(a) * r, 100 + Math.sin(a) * r];
    const [x1, y1] = point(RING_R - 9);
    const [x2, y2] = point(RING_R + 9);
    return { x1, y1, x2, y2 };
  });

  protected readonly valid = computed(() => {
    const value = this.weekStart();
    return !!value && isMonday(value);
  });
  protected readonly today = computed(() => todayIso(this.now()));
  protected readonly thisWeek = computed(() => mondayOf(this.today()));
  private readonly anchor = computed(() => (this.valid() ? this.weekStart()! : this.thisWeek()));
  protected readonly isThisWeek = computed(() => this.anchor() === this.thisWeek());
  protected readonly prev = computed(() => addDays(this.anchor(), -7));
  protected readonly next = computed(() => addDays(this.anchor(), 7));
  protected readonly title = computed(() => formatDateLong(this.anchor()));
  protected readonly eyebrow = computed(() => {
    const start = this.anchor();
    const end = addDays(start, 6);
    const short = (iso: string): string => `${weekdayName(iso, 'short')} ${dayOfMonth(iso)}`;
    return `Week ${isoWeekNumber(start)} · ${short(start)} – ${short(end)}`;
  });

  protected readonly summary = this.store.summary;

  protected readonly percent = computed(() => {
    const s = this.summary();
    return s && s.targetMinutes > 0 ? s.totalMinutes / s.targetMinutes : 0;
  });
  protected readonly percentLabel = computed(() => Math.round(this.percent() * 100));
  protected readonly progressValue = computed(() => Math.min(100, this.percentLabel()));
  protected readonly targetReached = computed(() => {
    const s = this.summary();
    return !!s && s.targetMinutes > 0 && s.totalMinutes >= s.targetMinutes;
  });
  protected readonly ringOffset = computed(() => RING_C * (1 - Math.min(1, this.percent())));
  /** Second lap: how far beyond the target the week went (0..1). */
  protected readonly lap = computed(() => Math.max(0, Math.min(1, this.percent() - 1)));
  protected readonly totalHours = computed(() => formatMinutes(this.summary()?.totalMinutes ?? 0));
  protected readonly ringLabel = computed(() => {
    const s = this.summary();
    return s ? `${formatDuration(s.totalMinutes)} of ${formatDuration(s.targetMinutes)}` : '';
  });

  private readonly dailyPace = computed(() => (this.summary()?.targetMinutes ?? 0) / WORKDAYS);
  private readonly scale = computed(() => {
    const max = Math.max(0, ...(this.summary()?.days ?? []).map((d) => d.totalMinutes));
    return Math.max(this.dailyPace() * 1.25, max * 1.12, 60);
  });
  protected readonly paceLine = computed(() => ({
    value: this.dailyPace() / this.scale(),
    label: formatMinutes(Math.round(this.dailyPace())),
  }));

  protected readonly columns = computed<DayColumn[]>(() => {
    const today = this.today();
    return (this.summary()?.days ?? []).map((day, index) => ({
      date: day.date,
      index,
      label: `${this.dayText(day)}. Open day.`,
      tip: this.dayText(day),
      axis: `${weekdayName(day.date, 'short')} ${dayOfMonth(day.date)}`,
      total: formatMinutes(day.totalMinutes),
      isToday: day.date === today,
      future: day.date > today,
      value: day.totalMinutes / this.scale(),
      segments: [...day.byProject].reverse(),
    }));
  });

  /** `Friday, 18 December 2026: 2 h 45 (Atlas 1 h 30, Orion 1 h 15)` — label and tooltip of a bar. */
  private dayText(day: DaySummary): string {
    if (!day.totalMinutes) return `${formatDateLong(day.date)}: nothing booked`;
    const parts = day.byProject.map(
      (p) =>
        `${this.projects.get(p.projectId)?.name ?? 'Unknown project'} ${formatDuration(p.minutes)}`,
    );
    return `${formatDateLong(day.date)}: ${formatDuration(day.totalMinutes)} (${parts.join(', ')})`;
  }

  protected readonly rows = computed<ProjectRow[]>(() => {
    const s = this.summary();
    if (!s) return [];
    return s.byProject.map((item) => {
      const project = this.projects.get(item.projectId);
      return {
        projectId: item.projectId,
        name: project?.name ?? 'Unknown project',
        client: project?.clientName ?? null,
        minutes: item.minutes,
        total: `${formatMinutes(item.minutes)} h`,
        percent: s.totalMinutes > 0 ? (item.minutes / s.totalMinutes) * 100 : 0,
      };
    });
  });

  protected readonly tiles = computed<Tile[]>(() => {
    const s = this.summary();
    if (!s) return [];
    const today = this.today();
    const remain = Math.max(0, s.targetMinutes - s.totalMinutes);
    const workdays = s.days.filter((d, i) => i < WORKDAYS && d.date <= today).length || 1;
    const avg = Math.round(s.totalMinutes / workdays / 15) * 15;
    const pace = this.dailyPace();
    const diff = Math.round(Math.abs(avg - pace) / 15) * 15;
    const busiest = s.days.reduce<DaySummary | null>(
      (best, d) => (d.totalMinutes > (best?.totalMinutes ?? 0) ? d : best),
      null,
    );
    const top = this.rows()[0];
    const split = (minutes: number): [string, string] => [
      String(Math.floor(minutes / 60)),
      `h ${String(minutes % 60).padStart(2, '0')}`,
    ];
    const [remainH, remainM] = split(remain);
    const [avgH, avgM] = split(avg);
    return [
      {
        label: 'Remaining',
        value: remainH,
        unit: remainM,
        delta: remain ? `to reach ${formatMinutes(s.targetMinutes)}` : 'Target reached',
        tone: remain ? 'down' : 'up',
      },
      {
        label: 'Avg / workday',
        value: avgH,
        unit: avgM,
        delta: `${avg >= pace ? '+' : '−'}${formatDuration(diff)} vs pace`,
        tone: avg >= pace ? 'up' : 'down',
      },
      {
        label: 'Busiest day',
        value: busiest ? weekdayName(busiest.date, 'short') : '–',
        unit: '',
        delta: busiest ? `${formatMinutes(busiest.totalMinutes)} h` : 'no data',
        tone: 'muted',
      },
      {
        label: 'Projects',
        value: String(s.byProject.length),
        unit: '',
        delta: top ? `top: ${top.name}` : 'none yet',
        tone: 'muted',
      },
    ];
  });

  /** Project pinned by clicking its row; hovering a row previews the same highlight. */
  protected readonly pinnedProject = signal<string | null>(null);
  protected readonly hoverProject = signal<string | null>(null);
  protected readonly highlighted = computed(() => this.pinnedProject() ?? this.hoverProject());

  protected readonly editingTarget = signal(false);
  protected readonly targetHours = signal(40);
  protected readonly targetError = signal<string | null>(null);

  constructor() {
    effect(() => {
      const start = this.weekStart();
      if (!start || !this.valid()) return;
      untracked(() => {
        this.pinnedProject.set(null);
        void this.store.load(start);
      });
    });
  }

  protected reload(): void {
    const start = this.weekStart();
    if (start) void this.store.load(start);
  }

  protected fmt(minutes: number): string {
    return formatMinutes(minutes);
  }

  protected colorVars(projectId: string): ProjectColorVars {
    return projectColorVars(this.projects.get(projectId)?.color);
  }

  protected segmentStyle(projectId: string, minutes: number): Record<string, string | number> {
    const highlighted = this.highlighted();
    return {
      ...this.colorVars(projectId),
      '--m': minutes,
      opacity: highlighted && highlighted !== projectId ? 0.22 : 1,
    };
  }

  protected rowStyle(row: ProjectRow): Record<string, string> {
    return { ...this.colorVars(row.projectId), '--p': row.percent.toFixed(1) };
  }

  protected togglePin(projectId: string): void {
    this.pinnedProject.update((current) => (current === projectId ? null : projectId));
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
