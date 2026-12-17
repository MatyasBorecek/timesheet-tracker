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
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { toApiError } from '../../core/api/api-error';
import { TimeEntry } from '../../core/api/generated';
import { NOW } from '../../core/time/now';
import {
  addDays,
  formatDateLong,
  formatMinutes,
  isIsoDate,
  minuteToTime,
  todayIso,
} from '../../shared/dates';
import {
  SLOTS_PER_DAY,
  SlotRange,
  clampSlot,
  entryToRange,
  occupiedSlots,
  rangeLayout,
  rangeToTimes,
  slotFromOffset,
  slotToMinute,
} from '../../shared/grid/grid-math';
import { PaintController } from '../../shared/grid/paint-controller';
import { EntriesStore } from '../../stores/entries.store';
import { ProjectsStore } from '../../stores/projects.store';
import { EntryEditorComponent } from './entry-editor.component';

const DEFAULT_CURSOR_SLOT = 32; // 08:00

@Component({
  selector: 'app-day-page',
  imports: [RouterLink, EntryEditorComponent],
  templateUrl: './day.page.html',
  styleUrl: './day.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DayPage {
  protected readonly entries = inject(EntriesStore);
  protected readonly projects = inject(ProjectsStore);
  private readonly router = inject(Router);
  private readonly now = inject(NOW);
  private readonly injector = inject(Injector);

  /** Route parameter `:date`. */
  readonly date = input<string>();

  protected readonly hours = Array.from({ length: 24 }, (_, hour) => hour);
  protected readonly validDate = computed(() => {
    const date = this.date();
    return isIsoDate(date) ? date : null;
  });
  protected readonly title = computed(() => formatDateLong(this.validDate() ?? ''));
  protected readonly prev = computed(() => addDays(this.validDate() ?? this.today(), -1));
  protected readonly next = computed(() => addDays(this.validDate() ?? this.today(), 1));

  protected readonly dayEntries = computed<TimeEntry[]>(() => {
    const date = this.validDate();
    return date ? (this.entries.byDate().get(date) ?? []) : [];
  });
  protected readonly total = computed(() =>
    formatMinutes(this.dayEntries().reduce((sum, e) => sum + e.durationMinutes, 0)),
  );

  private readonly selectedProjectId = signal<string | null>(null);
  protected readonly activeProjectId = computed<string | null>(() => {
    const active = this.projects.active();
    return active.find((p) => p.id === this.selectedProjectId())?.id ?? active[0]?.id ?? null;
  });

  private readonly editingId = signal<string | null>(null);
  /** Resolved from the store so remote updates show up and a remote delete closes the editor. */
  protected readonly editing = computed<TimeEntry | null>(() => {
    const id = this.editingId();
    return id ? (this.dayEntries().find((e) => e.id === id) ?? null) : null;
  });
  protected readonly actionError = signal<string | null>(null);

  private readonly occupied = computed(() => occupiedSlots(this.dayEntries()));
  protected readonly paint = new PaintController(() => this.occupied());
  protected readonly cursor = signal(DEFAULT_CURSOR_SLOT);
  protected readonly cursorRange = computed<SlotRange>(() => ({
    start: this.cursor(),
    end: this.cursor() + 1,
  }));
  protected readonly cursorAnnouncement = computed(() => {
    const slot = this.cursor();
    const taken = this.occupied()[slot] ? ', booked' : '';
    return `${minuteToTime(slotToMinute(slot))}${taken}${this.paint.active() ? ', painting' : ''}`;
  });
  private readonly cursorEl = viewChild<ElementRef<HTMLElement>>('cursorEl');

  constructor() {
    effect(() => {
      const date = this.validDate();
      if (!date) return;
      untracked(() => {
        this.editingId.set(null);
        void this.entries.load({ from: date, to: date });
      });
    });
  }

  protected openEditor(entry: TimeEntry): void {
    if (this.isPending(entry)) return; // temp id: nothing to patch until the server confirms
    this.editingId.set(entry.id);
  }

  protected closeEditor(): void {
    this.editingId.set(null);
  }

  protected today(): string {
    return todayIso(this.now());
  }

  protected goTo(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    if (isIsoDate(value)) void this.router.navigate(['/day', value]);
  }

  protected selectProject(event: Event): void {
    this.selectedProjectId.set((event.target as HTMLSelectElement).value);
  }

  // --- presentation helpers ---------------------------------------------------------------

  protected hourLabel(hour: number): string {
    return minuteToTime(hour * 60);
  }

  protected layout(range: SlotRange | TimeEntry): { topPct: number; heightPct: number } {
    return rangeLayout('start' in range ? range : entryToRange(range));
  }

  protected colorOf(projectId: string | null): string {
    return (projectId && this.projects.get(projectId)?.color) || 'var(--color-text-muted)';
  }

  protected projectName(projectId: string): string {
    return this.projects.get(projectId)?.name ?? 'Unknown project';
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

  protected isPending(entry: TimeEntry): boolean {
    return entry.id.startsWith('tmp-');
  }

  // --- pointer painting -------------------------------------------------------------------

  private slotAt(event: PointerEvent, column: HTMLElement): number {
    const rect = column.getBoundingClientRect();
    return slotFromOffset(event.clientY - rect.top, rect.height);
  }

  protected onPointerDown(event: PointerEvent, column: HTMLElement): void {
    if (event.button !== 0 || !this.canPaint()) return;
    const slot = this.slotAt(event, column);
    this.cursor.set(slot);
    if (this.paint.begin(slot)) column.setPointerCapture?.(event.pointerId);
  }

  protected onPointerMove(event: PointerEvent, column: HTMLElement): void {
    if (!this.paint.active()) return;
    const slot = this.slotAt(event, column);
    this.cursor.set(slot);
    this.paint.move(slot);
  }

  protected onPointerUp(event: PointerEvent, column: HTMLElement): void {
    if (!this.paint.active()) return;
    column.releasePointerCapture?.(event.pointerId);
    void this.commit(this.paint.end());
  }

  // --- keyboard ---------------------------------------------------------------------------

  protected onKeydown(event: KeyboardEvent): void {
    if (event.target !== event.currentTarget) return; // entry buttons handle their own keys
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault();
        const from = this.cursor();
        const to = clampSlot(from + (event.key === 'ArrowDown' ? 1 : -1));
        if (!this.paint.active() && event.shiftKey && this.canPaint()) this.paint.begin(from);
        this.cursor.set(to);
        this.paint.move(to);
        this.revealCursor();
        return;
      }
      case 'Enter':
      case ' ':
        event.preventDefault();
        if (this.paint.active()) void this.commit(this.paint.end());
        else if (this.canPaint()) this.paint.begin(this.cursor());
        return;
      case 'Escape':
        this.paint.cancel();
        return;
    }
  }

  private revealCursor(): void {
    afterNextRender(() => this.cursorEl()?.nativeElement.scrollIntoView?.({ block: 'nearest' }), {
      injector: this.injector,
    });
  }

  // --- mutations --------------------------------------------------------------------------

  private canPaint(): boolean {
    if (this.activeProjectId() && this.validDate()) return true;
    this.actionError.set('Create or select a project before booking time.');
    return false;
  }

  private async commit(range: SlotRange | null): Promise<void> {
    const date = this.validDate();
    const projectId = this.activeProjectId();
    if (!range || !date || !projectId) return;
    this.actionError.set(null);
    try {
      await this.entries.create({ date, projectId, ...rangeToTimes(range) });
    } catch (error) {
      this.actionError.set(toApiError(error).userMessage);
    }
  }

  protected async removeEntry(entry: TimeEntry, event: Event): Promise<void> {
    event.preventDefault();
    this.actionError.set(null);
    try {
      await this.entries.remove(entry.id);
    } catch (error) {
      this.actionError.set(toApiError(error).userMessage);
    }
  }

  protected readonly slotCount = SLOTS_PER_DAY;
}
