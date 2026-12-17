import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  Router,
  RouterStateSnapshot,
  UrlTree,
  provideRouter,
} from '@angular/router';
import { authGuard, guestGuard, safeReturnUrl } from './auth.guard';
import { AuthService } from './auth.service';

describe('auth guards', () => {
  const authenticated = signal(false);
  const route = {} as ActivatedRouteSnapshot;
  const state = (url: string): RouterStateSnapshot => ({ url }) as RouterStateSnapshot;

  beforeEach(() => {
    authenticated.set(false);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { isAuthenticated: authenticated.asReadonly() } },
      ],
    });
  });

  const run = (guard: typeof authGuard, url = '/'): ReturnType<typeof authGuard> =>
    TestBed.runInInjectionContext(() => guard(route, state(url)));

  describe('authGuard', () => {
    it('allows signed-in users', () => {
      authenticated.set(true);
      expect(run(authGuard, '/week')).toBe(true);
    });

    it('redirects anonymous users to /login with the returnUrl', () => {
      const result = run(authGuard, '/day/2025-03-24?view=grid');
      expect(result).toBeInstanceOf(UrlTree);
      const tree = result as UrlTree;
      expect(TestBed.inject(Router).serializeUrl(tree).split('?')[0]).toBe('/login');
      expect(tree.queryParams).toEqual({ returnUrl: '/day/2025-03-24?view=grid' });
    });
  });

  describe('guestGuard', () => {
    it('allows anonymous users', () => {
      expect(run(guestGuard, '/login')).toBe(true);
    });

    it('sends signed-in users to the app root', () => {
      authenticated.set(true);
      const result = run(guestGuard, '/login');
      expect(result).toBeInstanceOf(UrlTree);
      expect(TestBed.inject(Router).serializeUrl(result as UrlTree)).toBe('/');
    });
  });
});

describe('safeReturnUrl', () => {
  it.each(['/', '/week', '/day/2025-03-24', '/projects?archived=1#top', '/export/a/b'])(
    'accepts same-origin path %s',
    (value) => {
      expect(safeReturnUrl(value)).toBe(value);
    },
  );

  it.each([
    ['protocol-relative', '//evil.com'],
    ['protocol-relative with path', '//evil.com/week'],
    ['absolute http', 'http://evil.com'],
    ['absolute https', 'https://evil.com/week'],
    ['javascript scheme', 'javascript:alert(1)'],
    ['backslash trick', '/\\evil.com'],
    ['leading backslashes', '\\\\evil.com'],
    ['relative path', 'week'],
    ['bare host', 'evil.com'],
    ['empty', ''],
    ['null', null],
    ['undefined', undefined],
  ])('rejects %s', (_label, value) => {
    expect(safeReturnUrl(value)).toBeNull();
  });
});
