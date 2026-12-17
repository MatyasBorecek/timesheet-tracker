import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { MockInstance } from 'vitest';
import { Router, provideRouter } from '@angular/router';
import { ApiError } from '../api/api-error';
import { errorInterceptor } from '../api/error.interceptor';
import type { AuthResponse, ErrorCode, User } from '../api/generated';
import { provideApiConfiguration } from '../api/generated/api-configuration';
import { NOW } from '../time/now';
import { authInterceptor } from './auth.interceptor';
import { AuthService } from './auth.service';
import { TokenStore } from './token-store';

const REFRESH = { method: 'POST', url: '/api/v1/auth/refresh' };

const user: User = {
  id: 'u1',
  email: 'ada@example.com',
  displayName: 'Ada',
  weeklyTargetMinutes: 2400,
  createdAt: '2025-01-01T00:00:00Z',
};

function authResponse(accessToken: string): AuthResponse {
  return { accessToken, expiresIn: 900, tokenType: 'Bearer', user };
}

function problem(code: ErrorCode, status: number): Record<string, unknown> {
  return { type: 'about:blank', title: code, status, code };
}

function base64Url(value: string): string {
  return btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function jwtWithExp(expSeconds: number): string {
  return `${base64Url('{"alg":"HS256"}')}.${base64Url(JSON.stringify({ exp: expSeconds }))}.sig`;
}

/** Lets promise chains (refresh → retry) run to completion. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

interface Outcome {
  value?: unknown;
  error?: unknown;
  done: boolean;
}

describe('authInterceptor + AuthService', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;
  let auth: AuthService;
  let tokens: TokenStore;
  let navigate: MockInstance<Router['navigate']>;
  let nowMs: number;

  beforeEach(() => {
    nowMs = 1_000_000_000;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor, authInterceptor])),
        provideHttpClientTesting(),
        provideApiConfiguration('/api/v1'),
        provideRouter([]),
        { provide: NOW, useValue: () => nowMs },
      ],
    });
    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    tokens = TestBed.inject(TokenStore);
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  });

  afterEach(() => {
    httpMock.verify();
  });

  function get(url: string): Outcome {
    const outcome: Outcome = { done: false };
    http.get(url).subscribe({
      next: (value) => (outcome.value = value),
      error: (error: unknown) => {
        outcome.error = error;
        outcome.done = true;
      },
      complete: () => (outcome.done = true),
    });
    return outcome;
  }

  async function signIn(token: string): Promise<void> {
    const pending = auth.bootstrap();
    httpMock.expectOne(REFRESH).flush(authResponse(token));
    await pending;
    expect(auth.status()).toBe('authenticated');
  }

  function expire(url: string): void {
    httpMock
      .expectOne(url)
      .flush(problem('TOKEN_EXPIRED', 401), { status: 401, statusText: 'Unauthorized' });
  }

  describe('bearer token', () => {
    it('attaches the current access token', () => {
      tokens.set('tok-A');
      const outcome = get('/api/v1/projects');
      const req = httpMock.expectOne('/api/v1/projects');
      expect(req.request.headers.get('Authorization')).toBe('Bearer tok-A');
      req.flush([]);
      expect(outcome.value).toEqual([]);
    });

    it('sends no Authorization header without a token', () => {
      get('/api/v1/projects');
      const req = httpMock.expectOne('/api/v1/projects');
      expect(req.request.headers.has('Authorization')).toBe(false);
      req.flush([]);
    });

    it.each([
      '/api/v1/auth/login',
      '/api/v1/auth/register',
      '/api/v1/auth/refresh',
      '/api/v1/auth/logout',
      '/api/v1/auth/refresh?client=web',
    ])('skips auth endpoint %s (no bearer, no refresh on 401)', (url) => {
      tokens.set('tok-A');
      const outcome = get(url);
      const req = httpMock.expectOne(url);
      expect(req.request.headers.has('Authorization')).toBe(false);
      req.flush(problem('TOKEN_EXPIRED', 401), { status: 401, statusText: 'Unauthorized' });
      expect(outcome.error).toBeInstanceOf(ApiError);
      expect((outcome.error as ApiError).code).toBe('TOKEN_EXPIRED');
      httpMock.expectNone(REFRESH);
    });

    it('does attach the bearer to non-auth paths that merely start like one', () => {
      tokens.set('tok-A');
      get('/api/v1/auth/loginx');
      const req = httpMock.expectOne('/api/v1/auth/loginx');
      expect(req.request.headers.get('Authorization')).toBe('Bearer tok-A');
      req.flush({});
    });
  });

  describe('401 TOKEN_EXPIRED', () => {
    it('refreshes exactly once for concurrent 401s and retries all with the new token', async () => {
      await signIn('tok-A');
      const issued: string[] = [];
      auth.tokenIssued$.subscribe((t) => issued.push(t));

      const urls = ['/api/v1/projects', '/api/v1/timer', '/api/v1/me'];
      const outcomes = urls.map((url) => get(url));
      for (const url of urls) {
        const req = httpMock.expectOne(url);
        expect(req.request.headers.get('Authorization')).toBe('Bearer tok-A');
        req.flush(problem('TOKEN_EXPIRED', 401), { status: 401, statusText: 'Unauthorized' });
      }

      const refreshReqs = httpMock.match(REFRESH);
      expect(refreshReqs).toHaveLength(1);
      expect(refreshReqs[0].request.headers.has('Authorization')).toBe(false);
      refreshReqs[0].flush(authResponse('tok-B'));
      await settle();

      urls.forEach((url, i) => {
        const retry = httpMock.expectOne(url);
        expect(retry.request.headers.get('Authorization')).toBe('Bearer tok-B');
        retry.flush({ n: i });
      });
      expect(outcomes.map((o) => o.value)).toEqual([{ n: 0 }, { n: 1 }, { n: 2 }]);
      expect(outcomes.every((o) => o.done && o.error === undefined)).toBe(true);
      expect(issued).toEqual(['tok-B']);
      expect(tokens.access()).toBe('tok-B');
    });

    it('starts a new refresh for a later 401 once the previous one settled', async () => {
      await signIn('tok-A');
      get('/api/v1/projects');
      expire('/api/v1/projects');
      httpMock.expectOne(REFRESH).flush(authResponse('tok-B'));
      await settle();
      httpMock.expectOne('/api/v1/projects').flush([]);

      get('/api/v1/timer');
      expire('/api/v1/timer');
      httpMock.expectOne(REFRESH).flush(authResponse('tok-C'));
      await settle();
      const retry = httpMock.expectOne('/api/v1/timer');
      expect(retry.request.headers.get('Authorization')).toBe('Bearer tok-C');
      retry.flush({});
    });

    it('reuses a token rotated by another request instead of refreshing again', async () => {
      await signIn('tok-A');
      const outcome = get('/api/v1/projects');
      const req = httpMock.expectOne('/api/v1/projects');
      tokens.set('tok-B'); // another request refreshed meanwhile
      req.flush(problem('TOKEN_EXPIRED', 401), { status: 401, statusText: 'Unauthorized' });
      await settle();

      httpMock.expectNone(REFRESH);
      const retry = httpMock.expectOne('/api/v1/projects');
      expect(retry.request.headers.get('Authorization')).toBe('Bearer tok-B');
      retry.flush([]);
      expect(outcome.value).toEqual([]);
    });

    it('retries only once: a second TOKEN_EXPIRED is surfaced, not looped', async () => {
      await signIn('tok-A');
      const outcome = get('/api/v1/projects');
      expire('/api/v1/projects');
      httpMock.expectOne(REFRESH).flush(authResponse('tok-B'));
      await settle();
      expire('/api/v1/projects');
      await settle();

      httpMock.expectNone(REFRESH);
      httpMock.expectNone('/api/v1/projects');
      expect(outcome.error).toBeInstanceOf(ApiError);
      expect((outcome.error as ApiError).code).toBe('TOKEN_EXPIRED');
      expect((outcome.error as ApiError).status).toBe(401);
    });

    it('a rejected refresh (401) ends the session and navigates to /login', async () => {
      await signIn('tok-A');
      const outcome = get('/api/v1/projects');
      expire('/api/v1/projects');
      httpMock
        .expectOne(REFRESH)
        .flush(problem('UNAUTHORIZED', 401), { status: 401, statusText: 'Unauthorized' });
      await settle();

      expect(outcome.error).toBeInstanceOf(ApiError);
      expect((outcome.error as ApiError).code).toBe('UNAUTHORIZED');
      expect(auth.status()).toBe('anonymous');
      expect(auth.isAuthenticated()).toBe(false);
      expect(auth.user()).toBeNull();
      expect(tokens.access()).toBeNull();
      expect(navigate).toHaveBeenCalledTimes(1);
      expect(navigate).toHaveBeenCalledWith(['/login'], { queryParams: { returnUrl: '/' } });
      httpMock.expectNone('/api/v1/projects');
    });

    it('a refresh network error (status 0) keeps the session', async () => {
      await signIn('tok-A');
      const outcome = get('/api/v1/projects');
      expire('/api/v1/projects');
      httpMock.expectOne(REFRESH).error(new ProgressEvent('error'), { status: 0 });
      await settle();

      expect((outcome.error as ApiError).code).toBe('NETWORK');
      expect(auth.status()).toBe('authenticated');
      expect(auth.user()).toEqual(user);
      expect(tokens.access()).toBe('tok-A');
      expect(navigate).not.toHaveBeenCalled();
    });

    it.each([500, 503])('a refresh %i keeps the session', async (status) => {
      await signIn('tok-A');
      const outcome = get('/api/v1/projects');
      expire('/api/v1/projects');
      httpMock
        .expectOne(REFRESH)
        .flush(problem('INTERNAL', status), { status, statusText: 'Server Error' });
      await settle();

      expect((outcome.error as ApiError).status).toBe(status);
      expect(auth.status()).toBe('authenticated');
      expect(tokens.access()).toBe('tok-A');
      expect(navigate).not.toHaveBeenCalled();
    });
  });

  describe('other errors pass through untouched', () => {
    it('401 UNAUTHORIZED for a sent token refreshes once and retries once', async () => {
      await signIn('tok-A');
      const outcome = get('/api/v1/projects');
      httpMock
        .expectOne('/api/v1/projects')
        .flush(problem('UNAUTHORIZED', 401), { status: 401, statusText: 'Unauthorized' });
      httpMock.expectOne(REFRESH).flush(authResponse('tok-B'));
      await settle();
      const retry = httpMock.expectOne('/api/v1/projects');
      expect(retry.request.headers.get('Authorization')).toBe('Bearer tok-B');
      retry.flush(problem('UNAUTHORIZED', 401), { status: 401, statusText: 'Unauthorized' });
      httpMock.expectNone(REFRESH); // no loop
      expect((outcome.error as ApiError).code).toBe('UNAUTHORIZED');
    });

    it('401 UNAUTHORIZED without a sent token does not refresh', () => {
      const outcome = get('/api/v1/projects');
      httpMock
        .expectOne('/api/v1/projects')
        .flush(problem('UNAUTHORIZED', 401), { status: 401, statusText: 'Unauthorized' });
      httpMock.expectNone(REFRESH);
      expect((outcome.error as ApiError).code).toBe('UNAUTHORIZED');
    });

    it('401 with another code does not refresh', async () => {
      await signIn('tok-A');
      const outcome = get('/api/v1/projects');
      httpMock
        .expectOne('/api/v1/projects')
        .flush(problem('INVALID_CREDENTIALS', 401), { status: 401, statusText: 'Unauthorized' });
      httpMock.expectNone(REFRESH);
      expect((outcome.error as ApiError).code).toBe('INVALID_CREDENTIALS');
      expect(auth.status()).toBe('authenticated');
    });

    it('401 without a problem body does not refresh', () => {
      tokens.set('tok-A');
      const outcome = get('/api/v1/projects');
      httpMock
        .expectOne('/api/v1/projects')
        .flush('nope', { status: 401, statusText: 'Unauthorized' });
      httpMock.expectNone(REFRESH);
      expect((outcome.error as ApiError).code).toBe('UNKNOWN');
    });

    it('403/409 problems are converted to ApiError', () => {
      tokens.set('tok-A');
      const outcome = get('/api/v1/entries');
      httpMock
        .expectOne('/api/v1/entries')
        .flush(problem('ENTRY_OVERLAP', 409), { status: 409, statusText: 'Conflict' });
      httpMock.expectNone(REFRESH);
      expect((outcome.error as ApiError).hasCode('ENTRY_OVERLAP')).toBe(true);
    });
  });

  describe('AuthService', () => {
    it('starts with status unknown', () => {
      expect(auth.status()).toBe('unknown');
      expect(auth.isAuthenticated()).toBe(false);
    });

    it('bootstrap(): silent refresh success -> authenticated with user and token', async () => {
      const issued: string[] = [];
      auth.tokenIssued$.subscribe((t) => issued.push(t));
      const pending = auth.bootstrap();
      httpMock.expectOne(REFRESH).flush(authResponse('tok-A'));
      await pending;
      expect(auth.status()).toBe('authenticated');
      expect(auth.user()).toEqual(user);
      expect(tokens.access()).toBe('tok-A');
      expect(issued).toEqual(['tok-A']);
    });

    it('bootstrap(): rejected refresh -> anonymous, no navigation, never throws', async () => {
      const pending = auth.bootstrap();
      httpMock
        .expectOne(REFRESH)
        .flush(problem('UNAUTHORIZED', 401), { status: 401, statusText: 'Unauthorized' });
      await expect(pending).resolves.toBeUndefined();
      expect(auth.status()).toBe('anonymous');
      expect(tokens.access()).toBeNull();
      expect(navigate).not.toHaveBeenCalled();
    });

    it('bootstrap(): offline -> anonymous (status resolved), never throws', async () => {
      const pending = auth.bootstrap();
      httpMock.expectOne(REFRESH).error(new ProgressEvent('error'), { status: 0 });
      await expect(pending).resolves.toBeUndefined();
      expect(auth.status()).toBe('anonymous');
    });

    it('refresh() is single-flight when called directly', async () => {
      const a = auth.refresh();
      const b = auth.refresh();
      httpMock.expectOne(REFRESH).flush(authResponse('tok-A'));
      await expect(a).resolves.toBe('tok-A');
      await expect(b).resolves.toBe('tok-A');
    });

    it('login() stores the session; logout() clears it and navigates to /login', async () => {
      const login = auth.login({ email: 'ada@example.com', password: 'secret123' });
      const req = httpMock.expectOne({ method: 'POST', url: '/api/v1/auth/login' });
      expect(req.request.body).toEqual({ email: 'ada@example.com', password: 'secret123' });
      req.flush(authResponse('tok-A'));
      await login;
      expect(auth.status()).toBe('authenticated');
      expect(tokens.access()).toBe('tok-A');

      const logout = auth.logout();
      httpMock
        .expectOne({ method: 'POST', url: '/api/v1/auth/logout' })
        .flush(null, { status: 204, statusText: 'No Content' });
      await logout;
      expect(auth.status()).toBe('anonymous');
      expect(auth.user()).toBeNull();
      expect(tokens.access()).toBeNull();
      expect(navigate).toHaveBeenCalledWith(['/login']);
    });

    it('logout() clears the local session even when the server call fails', async () => {
      await signIn('tok-A');
      const logout = auth.logout();
      httpMock
        .expectOne({ method: 'POST', url: '/api/v1/auth/logout' })
        .error(new ProgressEvent('error'), { status: 0 });
      await logout;
      expect(auth.status()).toBe('anonymous');
      expect(tokens.access()).toBeNull();
    });

    it('login() rejects with a typed ApiError on bad credentials', async () => {
      const login = auth.login({ email: 'ada@example.com', password: 'wrong' });
      httpMock
        .expectOne({ method: 'POST', url: '/api/v1/auth/login' })
        .flush(problem('INVALID_CREDENTIALS', 401), { status: 401, statusText: 'Unauthorized' });
      await expect(login).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS', status: 401 });
      httpMock.expectNone(REFRESH);
      expect(auth.status()).toBe('unknown');
    });

    it('ensureFreshToken() returns a fresh token without a request', async () => {
      tokens.set(jwtWithExp(nowMs / 1000 + 600));
      await expect(auth.ensureFreshToken()).resolves.toBe(tokens.access());
      httpMock.expectNone(REFRESH);
    });

    it('ensureFreshToken() refreshes an expiring or missing token', async () => {
      tokens.set(jwtWithExp(nowMs / 1000 + 5)); // within the 10 s skew
      const pending = auth.ensureFreshToken();
      httpMock.expectOne(REFRESH).flush(authResponse('tok-new'));
      await expect(pending).resolves.toBe('tok-new');

      tokens.clear();
      const again = auth.ensureFreshToken();
      httpMock.expectOne(REFRESH).flush(authResponse('tok-newer'));
      await expect(again).resolves.toBe('tok-newer');
    });
  });
});
