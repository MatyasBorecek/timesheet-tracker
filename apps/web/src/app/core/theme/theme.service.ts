import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';

export type ThemePref = 'auto' | 'dark' | 'light';
export type Theme = 'dark' | 'light';

/** localStorage key; the no-flash script in `index.html` reads the same key. */
export const THEME_KEY = 'stint.theme';

const PREFS: readonly ThemePref[] = ['auto', 'dark', 'light'];

function isPref(value: unknown): value is ThemePref {
  return typeof value === 'string' && (PREFS as readonly string[]).includes(value);
}

/**
 * Theme preference (dark "Asphalt" by default, light "Paper", or follow the OS). Writes
 * `data-theme` (resolved) and `data-theme-pref` on `<html>`, which the design tokens key off.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly doc = inject(DOCUMENT);
  private readonly media: MediaQueryList | null =
    this.doc.defaultView?.matchMedia?.('(prefers-color-scheme: light)') ?? null;
  private readonly systemLight = signal(this.media?.matches ?? false);

  readonly pref = signal<ThemePref>(this.readStored());
  readonly theme = computed<Theme>(() => {
    const pref = this.pref();
    if (pref !== 'auto') return pref;
    return this.systemLight() ? 'light' : 'dark';
  });

  constructor() {
    const onChange = (event: MediaQueryListEvent): void => {
      this.systemLight.set(event.matches);
      this.apply();
    };
    this.media?.addEventListener?.('change', onChange);
    inject(DestroyRef).onDestroy(() => this.media?.removeEventListener?.('change', onChange));
    this.apply();
  }

  set(pref: ThemePref): void {
    this.pref.set(pref);
    try {
      this.doc.defaultView?.localStorage.setItem(THEME_KEY, pref);
    } catch {
      // Storage can be unavailable (privacy mode); the choice still applies for this session.
    }
    this.apply();
  }

  private readStored(): ThemePref {
    try {
      const stored = this.doc.defaultView?.localStorage.getItem(THEME_KEY);
      return isPref(stored) ? stored : 'dark';
    } catch {
      return 'dark';
    }
  }

  private apply(): void {
    const root = this.doc.documentElement;
    root.setAttribute('data-theme', this.theme());
    root.setAttribute('data-theme-pref', this.pref());
  }
}
