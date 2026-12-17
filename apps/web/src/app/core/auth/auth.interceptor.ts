import { HttpErrorResponse, HttpInterceptorFn, HttpRequest } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, from, switchMap, throwError } from 'rxjs';
import { problemCode } from '../api/api-error';
import { AuthService } from './auth.service';
import { TokenStore } from './token-store';

const AUTH_PATH = /\/auth\/(login|register|refresh|logout)(\?|$)/;

function withBearer<T>(req: HttpRequest<T>, token: string): HttpRequest<T> {
  return req.clone({ setHeaders: { Authorization: `Bearer ${token}` } });
}

/**
 * Attaches the bearer token and, on `401 TOKEN_EXPIRED` (or `UNAUTHORIZED` for a sent token), refreshes once (single-flight, shared
 * through {@link AuthService.refresh}) and retries the request a single time.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (AUTH_PATH.test(req.url)) return next(req);

  const auth = inject(AuthService);
  const tokens = inject(TokenStore);
  const sentWith = tokens.access();

  return next(sentWith ? withBearer(req, sentWith) : req).pipe(
    catchError((error: unknown) => {
      if (!(error instanceof HttpErrorResponse) || error.status !== 401) {
        return throwError(() => error);
      }
      // TOKEN_EXPIRED: the normal case. UNAUTHORIZED with a token we sent: the server no longer
      // accepts it (restart with a new secret, revoked user) — one refresh settles it either way:
      // success retries, a rejected refresh ends the session.
      const code = problemCode(error);
      if (code !== 'TOKEN_EXPIRED' && !(code === 'UNAUTHORIZED' && sentWith)) {
        return throwError(() => error);
      }
      // Another request may already have refreshed while this one was in flight.
      const current = tokens.access();
      const token$ = current && current !== sentWith ? Promise.resolve(current) : auth.refresh();
      return from(token$).pipe(switchMap((token) => next(withBearer(req, token))));
    }),
  );
};
