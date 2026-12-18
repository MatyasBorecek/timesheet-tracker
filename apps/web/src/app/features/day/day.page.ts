import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { CreateEntryRequest, TimeEntry } from '../../core/api/generated';
import { AuthService } from '../../core/auth/auth.service';
import { NOW } from '../../core/time/now';
import {
  addDays,
  dayOfMonth,
  formatDateLong,
  formatDuration,
  formatMinutes,
  isIsoDate,
  isoWeekNumber,
  minuteToTime,
  mondayOf,
  todayIso,
  weekdayName,
} from '../../shared/dates';
import {
  SLOTS_PER_DAY,
  SlotRange,
  clampSlot,
  entryToRange,
  findOverlap,
  minuteToSlot,
  occupiedSlots,
  rangeToTimes,
  slotFromOffset,
  slotToMinute,
} from '../../shared/grid/grid-math';
import { PaintController } from '../../shared/grid/paint-controller';
import { ProjectColorVars, projectColorVars } from '../../shared/project-color';
import { Announcer } from '../../shared/ui/announcer.service';
import { IconComponent } from '../../shared/ui/icon.component';
import { ToastService } from '../../shared/ui/toast.service';
import { EntriesStore } from '../../stores/entries.store';
import { ProjectsStore } from '../../stores/projects.store';
import { TimerStore } from '../../stores/timer.store';
import { findGaps, isEmptyPlan, moveRange, planErase, resizeRange } from './day-ops';
import { EntryEditorComponent } from './entry-editor.component';

const DEFAULT_CURSOR_SLOT = 32; // 08:00
const DAY_START_SLOT = 24; // 06:00, where Home jumps to
const DEFAULT_WEEKLY_TARGET = 2400;
const METER_CELLS = 32;
const MOVE_THRESHOLD_PX = 4;
const EDGE_SCROLL_PX = 48;
const NOW_REFRESH_MS = 20_000;
const NOTHING_BOOKED: readonly boolean[] = new Array<boolean>(SLOTS_PER_DAY).fill(false);

type Tool = 'paint' | 'erase';
type DragKind = 'move' | 'start' | 'end';

interface EntryDrag {
  readonly kind: DragKind;
  readonly entry: TimeEntry;
  readonly orig: SlotRange;
  readonly grab: number;
  readonly startY: number;
  readonly pointerId: number;
  started: boolean;
}

interface DayChip {
  readonly date: string;
  readonly weekday: string;
  readonly day: number;
  readonly total: string;
  readonly label: string;
  readonly isToday: boolean;
  readonly progress: number;
}

@Component({
  selector: 'app-day-page',
  imports: [RouterLink, EntryEditorComponent, IconComponent],
  templateUrl: './day.page.html',
  styleUrl: './day.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'cancelAll()' },
})
export class DayPage {
  protected readonly entries = inject(EntriesStore);
  protected readonly projects = inject(ProjectsStore);
  protected readonly timer = inject(TimerStore);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly announcer = inject(Announcer);
  private readonly now = inject(NOW);
  private readonly injector = inject(Injector);

  /** Route parameter `:date`. */
  readonly date = input<string>();

  protected readonly hours = Array.from({ length: 24 }, (_, hour) => hour);
  protected readonly slotCount = SLOTS_PER_DAY;

  // --- date & navigation ------------------------------------------------------------------

  protected readonly validDate = computed(() => {
    const date = this.date();
    return isIsoDate(date) ? date : null;
  });
  private readonly nowMs = signal(this.now());
  protected readonly todayDate = computed(() => todayIso(this.nowMs()));
  protected readonly isToday = computed(() => this.validDate() === this.todayDate());
  protected readonly title = computed(() => formatDateLong(this.validDate() ?? ''));
  protected readonly weekday = computed(() => weekdayName(this.validDate() ?? ''));
  protected readonly isoWeek = computed(() => isoWeekNumber(this.validDate() ?? this.todayDate()));
  protected readonly prev = computed(() => addDays(this.validDate() ?? this.todayDate(), -1));
  protected readonly next = computed(() => addDays(this.validDate() ?? this.todayDate(), 1));

  protected readonly dailyGoal = computed(() =>
    Math.round((this.auth.user()?.weeklyTargetMinutes ?? DEFAULT_WEEKLY_TARGET) / 5),
  );

  protected readonly week = computed<DayChip[]>(() => {
    const date = this.validDate();
    if (!date) return [];
    const monday = mondayOf(date);
    const byDate = this.entries.byDate();
    const goal = this.dailyGoal();
    return Array.from({ length: 7 }, (_, i) => {
      const day = addDays(monday, i);
      const minutes = (byDate.get(day) ?? []).reduce((sum, e) => sum + e.durationMinutes, 0);
      return {
        date: day,
        weekday: weekdayName(day, 'short'),
        day: dayOfMonth(day),
        total: minutes ? formatMinutes(minutes) : '–',
        label: `${formatDateLong(day)}, ${formatMinutes(minutes)} h`,
        isToday: day === this.todayDate(),
        progress: goal ? Math.min(1, minutes / goal) : 0,
      };
    });
  });

  // --- entries & totals -------------------------------------------------------------------

  protected readonly dayEntries = computed<TimeEntry[]>(() => {
    const date = this.validDate();
    return date ? (this.entries.byDate().get(date) ?? []) : [];
  });
  protected readonly totalMinutes = computed(() =>
    this.dayEntries().reduce((sum, e) => sum + e.durationMinutes, 0),
  );
  protected readonly total = computed(() => `${formatMinutes(this.totalMinutes())} h`);
  protected readonly totalParts = computed(() => ({
    h: Math.floor(this.totalMinutes() / 60),
    m: String(this.totalMinutes() % 60).padStart(2, '0'),
  }));
  protected readonly meter = computed(() => {
    const goal = this.dailyGoal();
    const on = goal
      ? Math.min(METER_CELLS, Math.round((this.totalMinutes() / goal) * METER_CELLS))
      : 0;
    return Array.from({ length: METER_CELLS }, (_, i) => i < on);
  });
  protected readonly goalLabel = computed(() => formatDuration(this.dailyGoal()));
  protected readonly cursorHour = computed(() => Math.floor(this.cursor() / 4));
  protected readonly time = minuteToTime;
  protected readonly goalReached = computed(() => this.totalMinutes() >= this.dailyGoal());
  protected readonly pace = computed(() =>
    this.goalReached()
      ? 'Daily goal reached.'
      : `${formatDuration(this.dailyGoal() - this.totalMinutes())} to the ${formatDuration(this.dailyGoal())} daily goal.`,
  );
  protected readonly byProject = computed(() => {
    const minutes = new Map<string, number>();
    for (const e of this.dayEntries())
      minutes.set(e.projectId, (minutes.get(e.projectId) ?? 0) + e.durationMinutes);
    return [...minutes.entries()]
      .map(([id, value]) => ({
        id,
        name: this.projectName(id),
        value: formatMinutes(value),
        minutes: value,
        vars: this.colorVars(id),
      }))
      .sort((a, b) => b.minutes - a.minutes);
  });
  protected readonly gaps = computed(() =>
    findGaps(this.dayEntries())
      .slice(0, 5)
      .map((range) => ({
        range,
        label: this.rangeLabel(range),
        duration: formatDuration((range.end - range.start) * 15),
      })),
  );

  // --- brush ------------------------------------------------------------------------------

  private readonly selectedProjectId = signal<string | null>(null);
  protected readonly activeProjectId = computed<string | null>(() => {
    const active = this.projects.active();
    return active.find((p) => p.id === this.selectedProjectId())?.id ?? active[0]?.id ?? null;
  });
  protected readonly quickProjects = computed(() => this.projects.active().slice(0, 9));
  protected readonly tool = signal<Tool>('paint');
  /** On touch screens a drag scrolls unless paint mode is on. */
  protected readonly paintMode = signal(false);

  private readonly occupied = computed(() => occupiedSlots(this.dayEntries()));
  protected readonly paint = new PaintController(() => this.occupied());
  protected readonly eraser = new PaintController(() => NOTHING_BOOKED);
  protected readonly selection = computed(() => {
    const erase = this.eraser.preview();
    const range = erase ?? this.paint.preview();
    if (!range) return null;
    return {
      range,
      erase: !!erase,
      duration: formatDuration((range.end - range.start) * 15),
      label: this.rangeLabel(range),
    };
  });
  /** The brush head sits on a booked slot: the selection stops short of it. */
  protected readonly blocked = computed(
    () => this.paint.active() && !!this.occupied()[this.cursor()],
  );

  // --- cursor, hover, now -----------------------------------------------------------------

  protected readonly cursor = signal(DEFAULT_CURSOR_SLOT);
  protected readonly hoverSlot = signal<number | null>(null);
  protected readonly cursorAnnouncement = computed(() => {
    const slot = this.cursor();
    const time = minuteToTime(slotToMinute(slot));
    const selection = this.selection();
    if (selection) return `${selection.erase ? 'Erasing' : 'Selected'} ${selection.label}`;
    const entry = this.entryAt(slot);
    return entry
      ? `${time}, ${this.projectName(entry.projectId)} ${this.timeSpan(entry)}`
      : `${time}, free`;
  });
  protected readonly nowMinute = computed(() => {
    if (!this.isToday()) return null;
    const now = new Date(this.nowMs());
    return now.getHours() * 60 + now.getMinutes();
  });
  protected readonly runBlock = computed(() => {
    const state = this.timer.state();
    const nowMinute = this.nowMinute();
    if (!state.running || !state.startedAt || nowMinute === null) return null;
    const started = new Date(Date.parse(state.startedAt));
    const startedToday = todayIso(started.getTime()) === this.validDate();
    const startedAt = started.getHours() * 60 + started.getMinutes();
    const startMinute = startedToday ? startedAt : 0;
    const s = slotToMinute(minuteToSlot(startMinute));
    return {
      s,
      d: Math.max(15, nowMinute - s),
      vars: this.colorVars(state.projectId ?? null),
      label: startedToday
        ? `Running since ${minuteToTime(startedAt)}`
        : `Running since ${todayIso(started.getTime())} ${minuteToTime(startedAt)}`,
    };
  });

  // --- editing ----------------------------------------------------------------------------

  private readonly editingId = signal<string | null>(null);
  /** Resolved from the store so remote updates show up and a remote delete closes the editor. */
  protected readonly editing = computed<TimeEntry | null>(() => {
    const id = this.editingId();
    return id ? (this.dayEntries().find((e) => e.id === id) ?? null) : null;
  });
  protected readonly freshId = signal<string | null>(null);

  // --- dragging entries -------------------------------------------------------------------

  private drag: EntryDrag | null = null;
  protected readonly dragPreview = signal<{ id: string; range: SlotRange } | null>(null);

  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  private readonly cursorEl = viewChild<ElementRef<HTMLElement>>('cursorEl');
  private readonly gridBody = viewChild<ElementRef<HTMLElement>>('body');

  constructor() {
    effect(() => {
      const date = this.validDate();
      if (!date) return;
      untracked(() => {
        this.editingId.set(null);
        this.cancelAll();
        this.cursor.set(DEFAULT_CURSOR_SLOT);
        const monday = mondayOf(date);
        void this.entries.load({ from: monday, to: addDays(monday, 6) });
        afterNextRender(() => this.scrollToStart(), { injector: this.injector });
      });
    });
    const tick = setInterval(() => this.nowMs.set(this.now()), NOW_REFRESH_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(tick));
  }

  // --- presentation helpers ---------------------------------------------------------------

  protected hourLabel(hour: number): string {
    return minuteToTime(hour * 60);
  }

  protected projectName(projectId: string): string {
    return this.projects.get(projectId)?.name ?? 'Unknown project';
  }

  protected colorVars(projectId: string | null): ProjectColorVars {
    return projectColorVars(projectId ? this.projects.get(projectId)?.color : null);
  }

  protected timeSpan(entry: TimeEntry): string {
    return `${minuteToTime(entry.startMinute)}–${minuteToTime(entry.startMinute + entry.durationMinutes)}`;
  }

  protected rangeLabel(range: SlotRange): string {
    return `${minuteToTime(slotToMinute(range.start))}–${minuteToTime(slotToMinute(range.end))}`;
  }

  protected entryLabel(entry: TimeEntry): string {
    const note = entry.note ? `, ${entry.note}` : '';
    return `${this.projectName(entry.projectId)}, ${this.timeSpan(entry)}${note}. Press Enter to edit, Delete to remove.`;
  }

  protected entryDuration(entry: TimeEntry): string {
    return formatDuration(entry.durationMinutes);
  }

  /** Position and colour of an entry block; a dragged entry follows the drag preview. */
  protected entryStyle(entry: TimeEntry): Record<string, string> {
    const preview = this.dragPreview();
    const times = preview?.id === entry.id ? rangeToTimes(preview.range) : entry;
    return {
      '--s': String(times.startMinute),
      '--d': String(times.durationMinutes),
      ...this.colorVars(entry.projectId),
    };
  }

  protected rangeStyle(range: SlotRange): Record<string, string> {
    const times = rangeToTimes(range);
    return { '--s': String(times.startMinute), '--d': String(times.durationMinutes) };
  }

  protected isPending(entry: TimeEntry): boolean {
    return entry.id.startsWith('tmp-');
  }

  private entryAt(slot: number): TimeEntry | undefined {
    return this.dayEntries().find((e) => {
      const range = entryToRange(e);
      return range.start <= slot && slot < range.end;
    });
  }

  // --- navigation & editor ----------------------------------------------------------------

  protected goTo(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    if (isIsoDate(value)) void this.router.navigate(['/day', value]);
  }

  protected openEditor(entry: TimeEntry): void {
    if (this.isPending(entry)) return; // temp id: nothing to patch until the server confirms
    if (this.tool() === 'erase') return; // erase mode: clicks erase, they do not edit
    this.editingId.set(entry.id);
  }

  protected closeEditor(): void {
    const id = this.editingId();
    this.editingId.set(null);
    // The editor held focus: give it back to the entry, or to the grid when the entry is gone.
    afterNextRender(() => this.focusEntryOrGrid(id), { injector: this.injector });
  }

  /**
   * Gives focus back to an entry (or the grid when it is gone), but only when focus was lost to
   * <body>: focus the user already put somewhere else stays there.
   */
  private focusEntryOrGrid(id: string | null): void {
    const body = this.gridBody()?.nativeElement;
    if (!body) return;
    const active = body.ownerDocument.activeElement;
    if (active && active !== body.ownerDocument.body) return;
    const entry = Array.from(body.querySelectorAll<HTMLElement>('[data-entry-id]')).find(
      (el) => el.dataset['entryId'] === id,
    );
    (entry ?? body).focus();
  }

  // --- brush ------------------------------------------------------------------------------

  protected selectProject(projectId: string): void {
    this.selectedProjectId.set(projectId);
    this.tool.set('paint');
  }

  protected onProjectSelect(event: Event): void {
    this.selectProject((event.target as HTMLSelectElement).value);
  }

  protected toggleEraser(): void {
    this.cancelAll();
    this.tool.update((tool) => (tool === 'erase' ? 'paint' : 'erase'));
  }

  private pickByKey(n: number): void {
    if (n === 0) {
      this.toggleEraser();
      this.announcer.say(this.tool() === 'erase' ? 'Eraser on' : 'Eraser off');
      return;
    }
    const project = this.quickProjects()[n - 1];
    if (!project) return;
    this.selectProject(project.id);
    this.announcer.say(`Painting with ${project.name}`);
  }

  // --- pointer: painting & erasing --------------------------------------------------------

  private slotAt(event: PointerEvent, body: HTMLElement): number {
    const rect = body.getBoundingClientRect();
    return slotFromOffset(event.clientY - rect.top, rect.height);
  }

  protected onGridPointerDown(event: PointerEvent, body: HTMLElement): void {
    if (event.button !== 0 || this.drag) return;
    if (event.pointerType === 'touch' && !this.paintMode()) return;
    const slot = this.slotAt(event, body);
    this.cursor.set(slot);
    if (this.tool() === 'erase' || event.altKey) {
      if (!this.validDate()) return;
      this.eraser.begin(slot);
    } else if (!this.canPaint() || !this.paint.begin(slot)) {
      return;
    }
    this.hoverSlot.set(null);
    body.setPointerCapture?.(event.pointerId);
  }

  protected onGridPointerMove(event: PointerEvent, body: HTMLElement): void {
    const slot = this.slotAt(event, body);
    if (this.drag) {
      this.dragMove(event, slot, body);
      return;
    }
    const brush = this.activeBrush();
    if (brush) {
      this.cursor.set(slot);
      brush.move(slot);
      this.edgeScroll(event);
      return;
    }
    if (event.pointerType !== 'touch') this.hoverSlot.set(this.occupied()[slot] ? null : slot);
  }

  protected onGridPointerUp(event: PointerEvent, body: HTMLElement): void {
    body.releasePointerCapture?.(event.pointerId);
    if (this.drag) {
      void this.finishDrag();
      return;
    }
    if (this.eraser.active()) void this.erase(this.eraser.end());
    else if (this.paint.active()) void this.commit(this.paint.end());
  }

  private activeBrush(): PaintController | null {
    if (this.eraser.active()) return this.eraser;
    return this.paint.active() ? this.paint : null;
  }

  /** Focus left the grid (not just moved to an entry inside it): drop any gesture. */
  protected onGridFocusOut(event: FocusEvent, body: HTMLElement): void {
    const next = event.relatedTarget;
    if (next instanceof Node && body.contains(next)) return;
    this.cancelAll();
  }

  /** Esc anywhere, pointer cancel or focus leaving the grid: drop the selection and any drag. */
  cancelAll(): void {
    this.paint.cancel();
    this.eraser.cancel();
    this.drag = null;
    this.dragPreview.set(null);
  }

  private edgeScroll(event: PointerEvent): void {
    const scroller = this.scroller()?.nativeElement;
    if (!scroller) return;
    const rect = scroller.getBoundingClientRect();
    if (event.clientY < rect.top + EDGE_SCROLL_PX) scroller.scrollTop -= 12;
    else if (event.clientY > rect.bottom - EDGE_SCROLL_PX) scroller.scrollTop += 12;
  }

  // --- pointer: moving & resizing entries -------------------------------------------------

  protected onEntryPointerDown(
    event: PointerEvent,
    entry: TimeEntry,
    body: HTMLElement,
    kind: DragKind,
  ): void {
    if (event.button !== 0 || this.isPending(entry)) return;
    if (this.tool() === 'erase' || event.altKey) return; // the grid erases through it
    event.stopPropagation();
    if (kind === 'move' && event.pointerType === 'touch') return;
    const orig = entryToRange(entry);
    this.drag = {
      kind,
      entry,
      orig,
      grab: this.slotAt(event, body) - orig.start,
      startY: event.clientY,
      pointerId: event.pointerId,
      started: kind !== 'move',
    };
    if (kind !== 'move') {
      event.preventDefault();
      body.setPointerCapture?.(event.pointerId);
      this.dragPreview.set({ id: entry.id, range: orig });
    }
  }

  private dragMove(event: PointerEvent, slot: number, body: HTMLElement): void {
    const drag = this.drag;
    if (!drag) return;
    if (!drag.started) {
      if (Math.abs(event.clientY - drag.startY) < MOVE_THRESHOLD_PX) return;
      drag.started = true;
      body.setPointerCapture?.(drag.pointerId);
    }
    const occupied = occupiedSlots(this.dayEntries(), drag.entry.id);
    const range =
      drag.kind === 'move'
        ? moveRange(drag.orig, slot - drag.grab, occupied)
        : resizeRange(drag.orig, drag.kind, slot, occupied);
    if (range) this.dragPreview.set({ id: drag.entry.id, range });
    this.cursor.set(slot);
    this.edgeScroll(event);
  }

  private async finishDrag(): Promise<void> {
    const drag = this.drag;
    const preview = this.dragPreview();
    this.drag = null;
    if (!drag?.started || !preview) {
      this.dragPreview.set(null);
      return; // a plain click: the button's click handler opens the editor
    }
    const { range } = preview;
    if (range.start === drag.orig.start && range.end === drag.orig.end) {
      this.dragPreview.set(null);
      return;
    }
    const verb = drag.kind === 'move' ? 'Moved' : 'Resized';
    await this.reschedule(drag.entry, range, verb, () => this.dragPreview.set(null));
  }

  // --- keyboard ---------------------------------------------------------------------------

  protected onKeydown(event: KeyboardEvent): void {
    if (event.target !== event.currentTarget) return; // entry buttons handle their own keys
    const { key } = event;
    if (/^[0-9]$/.test(key) && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      this.pickByKey(Number(key));
      return;
    }
    switch (key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault();
        const step = key === 'ArrowDown' ? 1 : -1;
        if (event.altKey) void this.nudgeAtCursor(step);
        else this.moveCursor(this.cursor() + step, event.shiftKey);
        return;
      }
      case 'PageDown':
      case 'PageUp':
        event.preventDefault();
        this.moveCursor(this.cursor() + (key === 'PageDown' ? 4 : -4), event.shiftKey);
        return;
      case 'Home':
        event.preventDefault();
        this.moveCursor(DAY_START_SLOT, event.shiftKey);
        return;
      case 'End': {
        event.preventDefault();
        const now = this.nowMinute();
        this.moveCursor(now === null ? SLOTS_PER_DAY - 1 : minuteToSlot(now), event.shiftKey);
        return;
      }
      case 'ArrowLeft':
      case 'ArrowRight':
        if (!event.shiftKey) return;
        event.preventDefault();
        void this.resizeAtCursor(event.altKey ? 'start' : 'end', key === 'ArrowRight' ? 1 : -1);
        return;
      case 'Enter':
      case ' ': {
        event.preventDefault();
        const brush = this.activeBrush();
        if (brush) this.finishBrush(brush);
        else {
          // The eraser starts on booked slots too; the paint brush opens what is there instead.
          const entry = this.tool() === 'paint' ? this.entryAt(this.cursor()) : undefined;
          if (entry) this.openEditor(entry);
          else this.startBrush(this.cursor());
        }
        return;
      }
      case 'Escape':
        this.cancelAll();
        return;
      case 'Delete':
      case 'Backspace': {
        event.preventDefault();
        const brush = this.activeBrush();
        if (brush) {
          const range = brush.end();
          void this.erase(range);
          return;
        }
        const entry = this.entryAt(this.cursor());
        if (entry && !this.isPending(entry)) void this.removeEntry(entry);
        return;
      }
    }
  }

  private moveCursor(slot: number, extend: boolean): void {
    const from = this.cursor();
    const to = clampSlot(slot);
    if (extend && !this.activeBrush()) this.startBrush(from);
    this.cursor.set(to);
    this.activeBrush()?.move(to);
    this.revealCursor();
  }

  private startBrush(slot: number): void {
    if (this.tool() === 'erase') {
      if (this.validDate()) this.eraser.begin(slot);
    } else if (this.canPaint()) {
      this.paint.begin(slot);
    }
  }

  private finishBrush(brush: PaintController): void {
    if (brush === this.eraser) void this.erase(brush.end());
    else void this.commit(brush.end());
  }

  private revealCursor(): void {
    afterNextRender(() => this.cursorEl()?.nativeElement.scrollIntoView?.({ block: 'nearest' }), {
      injector: this.injector,
    });
  }

  private scrollToStart(): void {
    const scroller = this.scroller()?.nativeElement;
    if (!scroller) return;
    const slotHeight = scroller.scrollHeight / SLOTS_PER_DAY || 24;
    const now = this.nowMinute();
    const anchor =
      now !== null && now >= 7 * 60 && now <= 21 * 60
        ? (now / 15) * slotHeight - scroller.clientHeight * 0.4
        : DEFAULT_CURSOR_SLOT * slotHeight - 6 - slotHeight * 4;
    scroller.scrollTop = Math.max(0, anchor);
  }

  private async nudgeAtCursor(step: number): Promise<void> {
    const entry = this.entryAt(this.cursor());
    if (!entry || this.isPending(entry)) return;
    const orig = entryToRange(entry);
    const range = moveRange(orig, orig.start + step, occupiedSlots(this.dayEntries(), entry.id));
    if (!range || range.start === orig.start) {
      this.announcer.say('Blocked by another entry');
      return;
    }
    this.cursor.update((c) => clampSlot(c + step));
    await this.reschedule(entry, range, 'Moved');
  }

  private async resizeAtCursor(edge: 'start' | 'end', step: number): Promise<void> {
    const entry = this.entryAt(this.cursor());
    if (!entry || this.isPending(entry)) return;
    const orig = entryToRange(entry);
    const range =
      edge === 'end'
        ? { start: orig.start, end: orig.end + step }
        : { start: orig.start + step, end: orig.end };
    if (
      range.end - range.start < 1 ||
      range.start < 0 ||
      range.end > SLOTS_PER_DAY ||
      findOverlap(range, this.dayEntries(), entry.id)
    ) {
      this.announcer.say('Cannot resize there');
      return;
    }
    await this.reschedule(entry, range, 'Resized');
  }

  // --- mutations --------------------------------------------------------------------------

  private canPaint(): boolean {
    if (this.activeProjectId() && this.validDate()) return true;
    this.toast.warn('Create or select a project before booking time.');
    return false;
  }

  private async commit(range: SlotRange | null): Promise<void> {
    const date = this.validDate();
    const projectId = this.activeProjectId();
    if (!range || !date || !projectId) return;
    try {
      const created = await this.entries.create({ date, projectId, ...rangeToTimes(range) });
      this.freshId.set(created.id);
      this.toast.success(
        `Booked ${this.projectName(projectId)} ${this.rangeLabel(range)} · ${formatDuration(created.durationMinutes)}`,
        { label: 'Undo', run: () => void this.attempt(() => this.entries.remove(created.id)) },
      );
    } catch (error) {
      this.toast.error(error);
    }
  }

  /** Moves or resizes `entry` to `range`; `beforeSave` runs once the optimistic update is applied. */
  private async reschedule(
    entry: TimeEntry,
    range: SlotRange,
    verb: string,
    beforeSave?: () => void,
  ): Promise<void> {
    const back = { startMinute: entry.startMinute, durationMinutes: entry.durationMinutes };
    const saving = this.entries.update(entry.id, rangeToTimes(range));
    beforeSave?.();
    try {
      await saving;
      this.toast.success(`${verb} to ${this.rangeLabel(range)}`, {
        label: 'Undo',
        run: () => void this.attempt(() => this.entries.update(entry.id, back)),
      });
    } catch (error) {
      this.toast.error(error);
    }
  }

  protected async removeEntry(entry: TimeEntry, event?: Event): Promise<void> {
    event?.preventDefault();
    if (this.isPending(entry)) return;
    // Deleting from the entry's own button removes the focused element: park the cursor there
    // and, once the delete settles, put focus on the grid (or back on the entry if it failed).
    const focused = !!event;
    if (focused) this.cursor.set(entryToRange(entry).start);
    const refocus = (id: string | null) => {
      if (focused) afterNextRender(() => this.focusEntryOrGrid(id), { injector: this.injector });
    };
    try {
      await this.entries.remove(entry.id);
      refocus(null);
      this.toast.warn(`Deleted ${this.projectName(entry.projectId)} ${this.timeSpan(entry)}`, {
        label: 'Undo',
        run: () => void this.attempt(() => this.entries.create(toCreate(entry))),
      });
    } catch (error) {
      refocus(entry.id);
      this.toast.error(error);
    }
  }

  /** Erases `range`: entries inside go, entries across an edge are trimmed or split. */
  private async erase(range: SlotRange | null): Promise<void> {
    if (!range) return;
    const plan = planErase(
      range,
      this.dayEntries().filter((e) => !this.isPending(e)),
    );
    if (isEmptyPlan(plan)) {
      this.announcer.say('Nothing to erase there');
      return;
    }
    const undo: (() => Promise<unknown>)[] = [];
    const times = (e: TimeEntry) => ({
      startMinute: e.startMinute,
      durationMinutes: e.durationMinutes,
    });
    try {
      for (const entry of plan.remove) {
        await this.entries.remove(entry.id);
        undo.push(() => this.entries.create(toCreate(entry)));
      }
      for (const { entry, range: keep } of plan.trim) {
        await this.entries.update(entry.id, rangeToTimes(keep));
        undo.push(() => this.entries.update(entry.id, times(entry)));
      }
      for (const { entry, left, right } of plan.split) {
        await this.entries.update(entry.id, rangeToTimes(left));
        undo.push(() => this.entries.update(entry.id, times(entry)));
        const created = await this.entries.create({ ...toCreate(entry), ...rangeToTimes(right) });
        undo.push(() => this.entries.remove(created.id));
      }
      this.toast.warn(`Erased ${this.rangeLabel(range)}`, {
        label: 'Undo',
        run: () => void this.undoAll(undo),
      });
    } catch (error) {
      this.toast.error(error);
      // Best effort: put back what already went through so a partial erase loses nothing.
      await this.undoAll(undo);
    }
  }

  private async undoAll(steps: readonly (() => Promise<unknown>)[]): Promise<void> {
    for (const step of [...steps].reverse()) {
      if (!(await this.attempt(step))) return;
    }
  }

  private async attempt(step: () => Promise<unknown>): Promise<boolean> {
    try {
      await step();
      return true;
    } catch (error) {
      this.toast.error(error, 'Undo failed:');
      return false;
    }
  }
}

function toCreate(entry: TimeEntry): CreateEntryRequest {
  return {
    date: entry.date,
    projectId: entry.projectId,
    startMinute: entry.startMinute,
    durationMinutes: entry.durationMinutes,
    ...(entry.note ? { note: entry.note } : {}),
  };
}
