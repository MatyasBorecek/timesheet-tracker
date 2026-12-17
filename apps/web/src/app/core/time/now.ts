import { InjectionToken } from '@angular/core';

/** Wall-clock source in epoch milliseconds. Overridable in tests. */
export const NOW = new InjectionToken<() => number>('NOW', {
  providedIn: 'root',
  factory: () => () => Date.now(),
});
