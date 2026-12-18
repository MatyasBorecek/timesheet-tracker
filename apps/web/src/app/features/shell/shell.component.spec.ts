import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { provideApiConfiguration } from '../../core/api/generated';
import { AuthService } from '../../core/auth/auth.service';
import { RealtimeService, RealtimeStatus } from '../../core/realtime/realtime.service';
import { THEME_KEY } from '../../core/theme/theme.service';
import { NOW } from '../../core/time/now';
import { TimerDockComponent } from '../timer/timer-dock.component';
import { ShellComponent } from './shell.component';

@Component({ template: '<h1 class="h1">Page</h1>' })
class PageStub {}

const NOW_MS = new Date(2026, 11, 18, 10, 0).getTime(); // Friday 2026-12-18, local time

describe('ShellComponent', () => {
  let fixture: ComponentFixture<ShellComponent>;
  let root: HTMLElement;
  let router: Router;
  let status: ReturnType<typeof signal<RealtimeStatus>>;
  let clock: number;
  const logout = vi.fn();

  beforeEach(async () => {
    localStorage.clear();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    clock = NOW_MS;
    status = signal<RealtimeStatus>('open');
    logout.mockReset();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideApiConfiguration('/api/v1'),
        provideRouter([
          { path: 'day/:date', component: PageStub, title: 'Day · Stint' },
          { path: 'week/:weekStart', component: PageStub, title: 'Week · Stint' },
          { path: 'projects', component: PageStub, title: 'Projects · Stint' },
          { path: 'export', component: PageStub, title: 'Export · Stint' },
        ]),
        { provide: NOW, useValue: () => clock },
        {
          provide: AuthService,
          useValue: {
            user: signal({
              displayName: 'Mia Novak',
              email: 'mia@example.com',
              weeklyTargetMinutes: 2400,
            }),
            logout,
          },
        },
        {
          provide: RealtimeService,
          useValue: { status, events$: new Subject(), resync$: new Subject<void>() },
        },
      ],
    });
    router = TestBed.inject(Router);
    fixture = TestBed.createComponent(ShellComponent);
    root = fixture.nativeElement as HTMLElement;
    await navigate('/day/2026-12-18');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-theme-pref');
  });

  async function navigate(url: string): Promise<void> {
    await router.navigateByUrl(url);
    await settle();
  }

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function press(
    key: string,
    target: EventTarget = document.body,
    init: KeyboardEventInit = {},
  ): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  }

  async function pressAndSettle(key: string): Promise<void> {
    press(key);
    await settle();
  }

  const q = <T extends Element = HTMLElement>(sel: string) =>
    root.querySelector<T & HTMLElement>(sel);
  const rail = () => q('nav.rail[aria-label="Main"]')!;
  const current = (nav: HTMLElement) =>
    Array.from(nav.querySelectorAll('[aria-current="page"]')).map((a) => a.textContent?.trim());

  describe('frame', () => {
    it('renders landmarks, a skip link and the user initials', () => {
      expect(q('a.skip')?.getAttribute('href')).toBe('#main');
      expect(q('main#main')).not.toBeNull();
      expect(root.querySelectorAll('nav[aria-label="Main"]')).toHaveLength(2);
      expect(q('#btn-user')?.textContent?.trim()).toBe('MN');
      expect(q('#btn-user')?.getAttribute('aria-label')).toBe('Account menu');
      expect(q('section.dock[aria-label="Timer"]')).not.toBeNull();
    });

    it('marks the current section in rail and tab bar', async () => {
      expect(current(rail())).toEqual(['Day']);
      await navigate('/week/2026-12-14');
      expect(current(rail())).toEqual(['Week']);
      await navigate('/export');
      expect(current(q('nav.tabbar')!)).toEqual(['Export']);
      expect(current(rail())).toEqual(['Export']);
    });

    it('links Day and Week to today and this week', () => {
      const links = Array.from(rail().querySelectorAll<HTMLAnchorElement>('a.nav-i')).map((a) =>
        a.getAttribute('href'),
      );
      expect(links).toEqual(['/day/2026-12-18', '/week/2026-12-14', '/projects', '/export']);
    });

    it('rolls the Day and Week links over at midnight', async () => {
      fixture.destroy();
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      try {
        fixture = TestBed.createComponent(ShellComponent);
        root = fixture.nativeElement as HTMLElement;
        await settle();
        clock = new Date(2026, 11, 21, 0, 1).getTime(); // Monday 00:01
        vi.advanceTimersByTime(60_000);
        await settle();
        const links = Array.from(rail().querySelectorAll<HTMLAnchorElement>('a.nav-i')).map((a) =>
          a.getAttribute('href'),
        );
        expect(links.slice(0, 2)).toEqual(['/day/2026-12-21', '/week/2026-12-21']);
      } finally {
        vi.useRealTimers();
      }
    });

    it('shows the connection state', async () => {
      const chip = () => q('[data-testid="connection"]')!;
      expect(chip().textContent?.trim()).toBe('Live');
      expect(chip().classList).toContain('live');
      status.set('reconnecting');
      await settle();
      expect(chip().textContent?.trim()).toBe('Reconnecting…');
      expect(chip().classList).toContain('warn');
      status.set('idle');
      await settle();
      expect(chip().textContent?.trim()).toBe('Offline');
      expect(chip().getAttribute('role')).toBe('status');
    });

    it('focuses the page heading when it opens after sign-in, not on a cold load', async () => {
      expect(document.activeElement).not.toBe(q('main .h1'));
      fixture.destroy();
      fixture = TestBed.createComponent(ShellComponent);
      root = fixture.nativeElement as HTMLElement;
      await navigate('/week/2026-12-14'); // the shell's first navigation, but not the app's
      expect(document.activeElement).toBe(q('main .h1'));
    });

    it('focuses the page heading and announces the page after navigation', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        await navigate('/projects');
        expect(document.activeElement).toBe(q('main .h1'));
        vi.advanceTimersByTime(50);
        fixture.detectChanges();
        expect(q('[data-testid="announcer"]')?.textContent?.trim()).toBe('Projects');
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('account menu and theme', () => {
    async function openMenu(): Promise<HTMLElement> {
      q('#btn-user')!.click();
      await settle();
      return q('[role="dialog"][aria-label="Account"]')!;
    }

    it('opens with the user, theme radios and actions', async () => {
      const menu = await openMenu();
      expect(q('#btn-user')?.getAttribute('aria-expanded')).toBe('true');
      expect(q('.topbar .who')?.textContent?.trim()).toBe('Mia Novak');
      expect(menu.textContent).toContain('mia@example.com');
      const radios = Array.from(menu.querySelectorAll('[role="radio"]'));
      expect(radios.map((r) => r.textContent?.trim())).toEqual(['Dark', 'Light', 'Auto']);
      expect(radios[0].getAttribute('aria-checked')).toBe('true');
      expect(document.activeElement).toBe(radios[0]);
    });

    it('switches the theme and persists the choice', async () => {
      const menu = await openMenu();
      menu.querySelector<HTMLElement>('[data-theme-set="light"]')!.click();
      await settle();
      expect(document.documentElement.getAttribute('data-theme')).toBe('light');
      expect(localStorage.getItem(THEME_KEY)).toBe('light');
      expect(menu.querySelector('[data-theme-set="light"]')?.getAttribute('aria-checked')).toBe(
        'true',
      );
      expect(menu.querySelector('[data-theme-set="dark"]')?.getAttribute('aria-checked')).toBe(
        'false',
      );
    });

    it('moves the theme with arrow keys like a radio group', async () => {
      const menu = await openMenu();
      press('ArrowRight', menu.querySelector('[data-theme-set="dark"]')!);
      await settle();
      expect(localStorage.getItem(THEME_KEY)).toBe('light');
      press('ArrowLeft', menu.querySelector('[data-theme-set="light"]')!);
      press('ArrowLeft', menu.querySelector('[data-theme-set="dark"]')!);
      await settle();
      expect(localStorage.getItem(THEME_KEY)).toBe('auto');
      expect(document.documentElement.getAttribute('data-theme-pref')).toBe('auto');
    });

    it('closes on Escape and returns focus to the avatar', async () => {
      await openMenu();
      press('Escape', q('[role="radio"]')!);
      await settle();
      expect(q('[aria-label="Account"]')).toBeNull();
      expect(document.activeElement).toBe(q('#btn-user'));
      expect(q('#btn-user')?.getAttribute('aria-expanded')).toBe('false');
    });

    it('closes on an outside pointer press', async () => {
      await openMenu();
      q('main')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      await settle();
      expect(q('[aria-label="Account"]')).toBeNull();
    });

    it('signs out', async () => {
      const menu = await openMenu();
      Array.from(menu.querySelectorAll<HTMLButtonElement>('.mi'))
        .find((b) => b.textContent?.includes('Sign out'))!
        .click();
      expect(logout).toHaveBeenCalledTimes(1);
    });

    it('signs out from the rail without opening the menu', () => {
      Array.from(rail().querySelectorAll<HTMLButtonElement>('button.nav-i'))
        .find((b) => b.textContent?.includes('Sign out'))!
        .click();
      expect(logout).toHaveBeenCalledTimes(1);
    });

    it('opens the shortcuts dialog from the menu', async () => {
      const menu = await openMenu();
      Array.from(menu.querySelectorAll<HTMLButtonElement>('.mi'))
        .find((b) => b.textContent?.includes('Keyboard shortcuts'))!
        .click();
      await settle();
      expect(q('dialog')?.hasAttribute('open')).toBe(true);
      expect(q('dialog h2')?.textContent).toBe('Shortcuts');
    });
  });

  describe('global shortcuts', () => {
    it('navigates with g-chords', async () => {
      await pressAndSettle('g');
      await pressAndSettle('w');
      expect(router.url).toBe('/week/2026-12-14');
      await pressAndSettle('g');
      await pressAndSettle('p');
      expect(router.url).toBe('/projects');
      await pressAndSettle('g');
      await pressAndSettle('d');
      expect(router.url).toBe('/day/2026-12-18');
    });

    it('drops a chord after the timeout', async () => {
      await pressAndSettle('g');
      clock += 1500;
      await pressAndSettle('w');
      expect(router.url).toBe('/day/2026-12-18');
    });

    it('steps days and weeks with [ and ]', async () => {
      await pressAndSettle(']');
      expect(router.url).toBe('/day/2026-12-19');
      await pressAndSettle('[');
      await pressAndSettle('[');
      expect(router.url).toBe('/day/2026-12-17');
      await navigate('/week/2026-12-14');
      await pressAndSettle('[');
      expect(router.url).toBe('/week/2026-12-07');
    });

    it('keeps focus inside the page when only the date changes', async () => {
      const inPage = document.createElement('button');
      q('main')!.appendChild(inPage);
      inPage.focus();
      press(']', inPage);
      await settle();
      await new Promise((resolve) => setTimeout(resolve));
      expect(router.url).toBe('/day/2026-12-19');
      expect(document.activeElement).toBe(inPage);
      inPage.remove();
    });

    it('jumps to today with . on the day and week views', async () => {
      await navigate('/day/2026-01-02');
      await pressAndSettle('.');
      expect(router.url).toBe('/day/2026-12-18');
      await navigate('/week/2026-01-05');
      await pressAndSettle('.');
      expect(router.url).toBe('/week/2026-12-14');
    });

    it('opens export with e and help with ?', async () => {
      await pressAndSettle('e');
      expect(router.url).toBe('/export');
      await pressAndSettle('?');
      expect(q('dialog')?.hasAttribute('open')).toBe(true);
      // While a dialog is open the shortcuts are off.
      await pressAndSettle('g');
      await pressAndSettle('d');
      expect(router.url).toBe('/export');
    });

    it('toggles the timer with t', async () => {
      const toggle = vi.spyOn(TimerDockComponent.prototype, 'toggle').mockResolvedValue(undefined);
      await pressAndSettle('t');
      expect(toggle).toHaveBeenCalledTimes(1);
      toggle.mockRestore();
    });

    it('ignores keys typed into fields or with modifiers', async () => {
      const toggle = vi.spyOn(TimerDockComponent.prototype, 'toggle').mockResolvedValue(undefined);
      press('t', q('#dock-note')!);
      press('e', document.body, { ctrlKey: true });
      await settle();
      expect(toggle).not.toHaveBeenCalled();
      expect(router.url).toBe('/day/2026-12-18');
      toggle.mockRestore();
    });
  });
});
