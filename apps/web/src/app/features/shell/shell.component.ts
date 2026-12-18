import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { Title } from '@angular/platform-browser';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { RealtimeService } from '../../core/realtime/realtime.service';
import { ThemePref, ThemeService } from '../../core/theme/theme.service';
import { NOW } from '../../core/time/now';
import { addDays, isIsoDate, mondayOf, todayIso } from '../../shared/dates';
import { Announcer } from '../../shared/ui/announcer.service';
import { DialogComponent } from '../../shared/ui/dialog.component';
import { IconComponent } from '../../shared/ui/icon.component';
import { IconName } from '../../shared/ui/icons';
import { LogoComponent } from '../../shared/ui/logo.component';
import { ToastHostComponent } from '../../shared/ui/toast-host.component';
import { TimerDockComponent } from '../timer/timer-dock.component';

type Section = 'day' | 'week' | 'projects' | 'export' | '';

interface NavItem {
  readonly label: string;
  readonly icon: IconName;
  readonly link: readonly string[];
  readonly match: Section;
  readonly tip: string;
}

interface KeyRow {
  readonly keys: readonly string[];
  readonly what: string;
}

/** Second key of a `g` chord must follow within this many milliseconds. */
const CHORD_MS = 1100;

/**
 * Authenticated app frame: rail (≥1024 px) or tab bar, top bar with connection state and the
 * account menu, the timer dock, toasts, the shortcuts dialog and app-wide keyboard shortcuts.
 */
@Component({
  selector: 'app-shell',
  imports: [
    RouterOutlet,
    RouterLink,
    TimerDockComponent,
    IconComponent,
    LogoComponent,
    DialogComponent,
    ToastHostComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    style: 'display: contents',
    '(document:keydown)': 'onKey($event)',
    '(document:pointerdown)': 'onPointerDown($event)',
  },
  templateUrl: './shell.component.html',
})
export class ShellComponent {
  protected readonly auth = inject(AuthService);
  protected readonly theme = inject(ThemeService);
  protected readonly announcer = inject(Announcer);
  private readonly realtime = inject(RealtimeService);
  private readonly router = inject(Router);
  private readonly title = inject(Title);
  private readonly doc = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly now = inject(NOW);

  private readonly dock = viewChild.required(TimerDockComponent);
  private readonly userBtn = viewChild.required<ElementRef<HTMLButtonElement>>('userBtn');
  private readonly menu = viewChild<ElementRef<HTMLElement>>('menu');

  protected readonly menuOpen = signal(false);
  protected readonly menuPos = signal({ top: 0, right: 0 });
  protected readonly helpOpen = signal(false);
  private chordAt = 0;
  /** Today's ISO date, re-read every minute so nav links roll over at midnight. */
  private readonly todayDate = signal('');

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  /** First path segment and its parameter, e.g. `['day', '2026-12-18']`. */
  private readonly segments = computed(() => {
    const path = this.url().split(/[?#]/)[0];
    return path.split('/').filter(Boolean);
  });

  protected readonly section = computed<Section>(() => {
    const first = this.segments()[0];
    return first === 'day' || first === 'week' || first === 'projects' || first === 'export'
      ? first
      : '';
  });

  protected readonly nav = computed<NavItem[]>(() => [
    { label: 'Day', icon: 'day', link: ['/day', this.today()], match: 'day', tip: 'Day (G D)' },
    {
      label: 'Week',
      icon: 'week',
      link: ['/week', mondayOf(this.today())],
      match: 'week',
      tip: 'Week (G W)',
    },
    {
      label: 'Projects',
      icon: 'folder',
      link: ['/projects'],
      match: 'projects',
      tip: 'Projects (G P)',
    },
    { label: 'Export', icon: 'download', link: ['/export'], match: 'export', tip: 'Export (E)' },
  ]);

  protected readonly conn = computed(() => {
    switch (this.realtime.status()) {
      case 'open':
        return { kind: 'live', label: 'Live' } as const;
      case 'idle':
        return { kind: 'bad', label: 'Offline' } as const;
      default:
        return { kind: 'warn', label: 'Reconnecting…' } as const;
    }
  });

  protected readonly initials = computed(() => {
    const name = this.auth.user()?.displayName?.trim() ?? '';
    const parts = name.split(/\s+/).filter(Boolean);
    if (parts.length === 0) return '?';
    const first = parts[0][0] ?? '';
    const last = parts.length > 1 ? (parts[parts.length - 1][0] ?? '') : '';
    return (first + last).toUpperCase();
  });

  protected readonly themes: readonly { value: ThemePref; label: string; icon: IconName }[] = [
    { value: 'dark', label: 'Dark', icon: 'moon' },
    { value: 'light', label: 'Light', icon: 'sun' },
    { value: 'auto', label: 'Auto', icon: 'auto' },
  ];

  protected readonly globalKeys: readonly KeyRow[] = [
    { keys: ['G', 'D'], what: 'Day view' },
    { keys: ['G', 'W'], what: 'Week view' },
    { keys: ['G', 'P'], what: 'Projects' },
    { keys: ['.'], what: 'Jump to today' },
    { keys: ['[', ']'], what: 'Previous / next day or week' },
    { keys: ['T'], what: 'Start or stop the timer' },
    { keys: ['E'], what: 'Export' },
    { keys: ['?'], what: 'This list' },
  ];

  protected readonly gridKeys: readonly KeyRow[] = [
    { keys: ['↑', '↓'], what: 'Move one slot' },
    { keys: ['PgUp', 'PgDn'], what: 'Move one hour' },
    { keys: ['Home', 'End'], what: 'Jump to 06:00 / now' },
    { keys: ['Shift', '↑ ↓'], what: 'Extend selection' },
    { keys: ['Shift', '← →'], what: 'Shorten / lengthen entry' },
    { keys: ['Alt', '↑ ↓'], what: 'Move entry' },
    { keys: ['1', '–', '9'], what: 'Pick a brush' },
    { keys: ['0'], what: 'Eraser' },
    { keys: ['Enter'], what: 'Paint selection, or open entry' },
    { keys: ['Del'], what: 'Erase selection' },
    { keys: ['Esc'], what: 'Cancel drag' },
  ];

  constructor() {
    this.todayDate.set(todayIso(this.now()));
    const tick = setInterval(() => this.todayDate.set(todayIso(this.now())), 60_000);
    inject(DestroyRef).onDestroy(() => clearInterval(tick));
    let first = true;
    let lastSection = this.section();
    this.router.events
      .pipe(
        filter((e): e is NavigationEnd => e instanceof NavigationEnd),
        takeUntilDestroyed(inject(DestroyRef)),
      )
      .subscribe((event) => {
        this.menuOpen.set(false);
        const section = this.section();
        const sameSection = section === lastSection;
        lastSection = section;
        if (first) {
          first = false;
          // A cold page load keeps the browser's own focus start. Arriving from sign-in (a later
          // navigation id) the form that held focus is gone: land on the page heading instead.
          if (event.id > 1) afterNextRender(() => this.focusPage(), { injector: this.injector });
          return;
        }
        // `[` / `]` and date pickers only change the date: keep focus where the user is.
        const active = this.doc.activeElement;
        if (
          sameSection &&
          section !== '' &&
          active &&
          this.doc.getElementById('main')?.contains(active)
        ) {
          return;
        }
        afterNextRender(() => this.focusPage(), { injector: this.injector });
      });
  }

  protected today(): string {
    return this.todayDate();
  }

  protected skipToMain(event: Event): void {
    event.preventDefault();
    this.doc.getElementById('main')?.focus();
  }

  protected openHelp(): void {
    this.helpOpen.set(true);
  }

  protected toggleMenu(): void {
    if (this.menuOpen()) {
      this.closeMenu(false);
      return;
    }
    const rect = this.userBtn().nativeElement.getBoundingClientRect();
    const width = this.doc.defaultView?.innerWidth ?? 0;
    this.menuPos.set({ top: rect.bottom + 8, right: Math.max(12, width - rect.right) });
    this.menuOpen.set(true);
    afterNextRender(
      () => {
        const el = this.menu()?.nativeElement;
        el?.querySelector<HTMLElement>('[role="radio"][tabindex="0"]')?.focus();
      },
      { injector: this.injector },
    );
  }

  protected closeMenu(returnFocus: boolean, event?: Event): void {
    event?.stopPropagation();
    this.menuOpen.set(false);
    if (returnFocus) this.userBtn().nativeElement.focus();
  }

  protected setTheme(pref: ThemePref): void {
    this.theme.set(pref);
  }

  /** Roving radio group: arrows move and select, like native radios. */
  protected onThemeKey(event: KeyboardEvent): void {
    const step =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? -1
          : 0;
    if (!step) return;
    event.preventDefault();
    const i = this.themes.findIndex((t) => t.value === this.theme.pref());
    const next = this.themes[(i + step + this.themes.length) % this.themes.length];
    this.theme.set(next.value);
    const group = (event.currentTarget as HTMLElement).parentElement;
    group?.querySelector<HTMLElement>(`[data-theme-set="${next.value}"]`)?.focus();
  }

  protected signOut(): void {
    this.menuOpen.set(false);
    this.auth.logout();
  }

  protected onPointerDown(event: PointerEvent): void {
    if (!this.menuOpen()) return;
    const target = event.target as Node | null;
    const menu = this.menu()?.nativeElement;
    if (target && (menu?.contains(target) || this.userBtn().nativeElement.contains(target))) return;
    this.menuOpen.set(false);
  }

  protected onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape' && this.menuOpen()) {
      this.closeMenu(true, event);
      return;
    }
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    if (this.isTyping(event.target) || this.doc.querySelector('dialog[open]')) return;

    const key = event.key;
    const now = this.now();
    if (this.chordAt && now - this.chordAt < CHORD_MS) {
      this.chordAt = 0;
      const to = ({ d: 'day', w: 'week', p: 'projects' } as const)[key.toLowerCase()];
      if (to) {
        event.preventDefault();
        void this.go(to);
        return;
      }
    }
    switch (key) {
      case 'g':
        this.chordAt = now;
        return;
      case '.':
        event.preventDefault();
        void this.router.navigate(
          this.section() === 'week' ? ['/week', mondayOf(this.today())] : ['/day', this.today()],
        );
        return;
      case '[':
      case ']':
        this.step(key === '[' ? -1 : 1, event);
        return;
      case 'e':
        event.preventDefault();
        void this.router.navigateByUrl('/export');
        return;
      case '?':
        event.preventDefault();
        this.openHelp();
        return;
      case 't':
        event.preventDefault();
        this.dock().toggle();
        return;
    }
  }

  private go(to: 'day' | 'week' | 'projects'): Promise<boolean> {
    const link = this.nav().find((n) => n.match === to)?.link ?? ['/'];
    return this.router.navigate([...link]);
  }

  /** `[` / `]`: previous or next day on the day view, week on the week view. */
  private step(direction: 1 | -1, event: Event): void {
    const [section, param] = this.segments();
    if ((section !== 'day' && section !== 'week') || !param || !isIsoDate(param)) return;
    event.preventDefault();
    const days = section === 'week' ? 7 * direction : direction;
    const base = section === 'week' ? mondayOf(param) : param;
    void this.router.navigate([`/${section}`, addDays(base, days)]);
  }

  private isTyping(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
  }

  /** After a route change: top of the page, focus the heading, announce the page name. */
  private focusPage(): void {
    this.doc.defaultView?.scrollTo?.({ top: 0 });
    const main = this.doc.getElementById('main');
    const heading = main?.querySelector<HTMLElement>('.h1, h1');
    if (heading) {
      if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
      heading.focus({ preventScroll: true });
    } else {
      main?.focus({ preventScroll: true });
    }
    this.announcer.say(this.title.getTitle().replace(/ · Stint$/, ''));
  }
}
