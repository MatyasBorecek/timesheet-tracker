import { TestBed } from '@angular/core/testing';
import { THEME_KEY, ThemeService } from './theme.service';

interface FakeMedia {
  matches: boolean;
  listeners: ((e: MediaQueryListEvent) => void)[];
}

function stubMatchMedia(matches: boolean): FakeMedia {
  const media: FakeMedia = { matches, listeners: [] };
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      get matches() {
        return media.matches;
      },
      addEventListener: (_: string, fn: (e: MediaQueryListEvent) => void) =>
        media.listeners.push(fn),
      removeEventListener: vi.fn(),
    })),
  );
  return media;
}

describe('ThemeService', () => {
  const root = document.documentElement;

  beforeEach(() => {
    localStorage.clear();
    root.removeAttribute('data-theme');
    root.removeAttribute('data-theme-pref');
  });

  afterEach(() => vi.unstubAllGlobals());

  it('defaults to the dark theme and marks <html>', () => {
    stubMatchMedia(true);
    const theme = TestBed.inject(ThemeService);
    expect(theme.pref()).toBe('dark');
    expect(theme.theme()).toBe('dark');
    expect(root.getAttribute('data-theme')).toBe('dark');
    expect(root.getAttribute('data-theme-pref')).toBe('dark');
  });

  it('restores a stored preference', () => {
    stubMatchMedia(false);
    localStorage.setItem(THEME_KEY, 'light');
    const theme = TestBed.inject(ThemeService);
    expect(theme.theme()).toBe('light');
    expect(root.getAttribute('data-theme')).toBe('light');
  });

  it('ignores a corrupt stored value', () => {
    stubMatchMedia(false);
    localStorage.setItem(THEME_KEY, 'neon');
    expect(TestBed.inject(ThemeService).pref()).toBe('dark');
  });

  it('persists the toggle and applies it', () => {
    stubMatchMedia(false);
    const theme = TestBed.inject(ThemeService);
    theme.set('light');
    expect(localStorage.getItem(THEME_KEY)).toBe('light');
    expect(root.getAttribute('data-theme')).toBe('light');
    expect(root.getAttribute('data-theme-pref')).toBe('light');
  });

  it('follows the OS in auto mode, including later changes', () => {
    const media = stubMatchMedia(true);
    const theme = TestBed.inject(ThemeService);
    theme.set('auto');
    expect(theme.theme()).toBe('light');
    expect(root.getAttribute('data-theme')).toBe('light');
    expect(root.getAttribute('data-theme-pref')).toBe('auto');

    media.matches = false;
    media.listeners.forEach((fn) => fn({ matches: false } as MediaQueryListEvent));
    expect(theme.theme()).toBe('dark');
    expect(root.getAttribute('data-theme')).toBe('dark');
  });

  it('works without matchMedia', () => {
    vi.stubGlobal('matchMedia', undefined);
    const theme = TestBed.inject(ThemeService);
    theme.set('auto');
    expect(theme.theme()).toBe('dark');
  });
});
