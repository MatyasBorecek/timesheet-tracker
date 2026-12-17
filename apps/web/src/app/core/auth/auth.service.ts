import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Subject } from 'rxjs';
import { toApiError } from '../api/api-error';
import {
  Api,
  AuthResponse,
  LoginRequest,
  RegisterRequest,
  UpdateMeRequest,
  User,
} from '../api/generated';
import { login, logout, refresh, register, updateMe } from '../api/generated/functions';
import { NOW } from '../time/now';
import { isExpiring } from './jwt';
import { TokenStore } from './token-store';

export type AuthStatus = 'unknown' | 'authenticated' | 'anonymous';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(Api);
  private readonly tokens = inject(TokenStore);
  private readonly router = inject(Router);
  private readonly now = inject(NOW);

  private readonly _user = signal<User | null>(null);
  private readonly _status = signal<AuthStatus>('unknown');
  private inflight: Promise<string> | null = null;
  private readonly _tokenIssued = new Subject<string>();

  readonly user = this._user.asReadonly();
  readonly status = this._status.asReadonly();
  readonly isAuthenticated = computed(() => this._status() === 'authenticated');
  /** Emits every newly issued access token (login, register, refresh). */
  readonly tokenIssued$ = this._tokenIssued.asObservable();

  /** Tries a silent refresh with the httpOnly cookie. Never throws; leaves the status resolved. */
  async bootstrap(): Promise<void> {
    try {
      await this.refresh();
    } catch {
      this._status.set('anonymous');
    }
  }

  async login(request: LoginRequest): Promise<void> {
    this.setSession(await this.api.invoke(login, { body: request }));
  }

  async register(request: RegisterRequest): Promise<void> {
    this.setSession(await this.api.invoke(register, { body: request }));
  }

  async logout(): Promise<void> {
    try {
      await this.api.invoke(logout, {});
    } catch {
      /* logout is idempotent; clear the local session regardless */
    }
    this.clearSession();
    await this.router.navigate(['/login']);
  }

  async updateProfile(patch: UpdateMeRequest): Promise<void> {
    this._user.set(await this.api.invoke(updateMe, { body: patch }));
  }

  /**
   * Rotates the refresh cookie and returns the new access token. Single-flight: concurrent
   * callers share one request, so the rotating refresh token is never presented twice.
   * A rejected refresh ends the session; a transport failure keeps it (we are only offline).
   */
  refresh(): Promise<string> {
    if (!this.inflight) {
      const wasAuthenticated = this._status() === 'authenticated';
      this.inflight = this.api
        .invoke(refresh, {})
        .then(
          (response) => {
            this.setSession(response);
            return response.accessToken;
          },
          (error: unknown) => {
            const apiError = toApiError(error);
            if (apiError.code !== 'NETWORK' && apiError.status < 500) {
              this.clearSession();
              if (wasAuthenticated) {
                void this.router.navigate(['/login'], {
                  queryParams: { returnUrl: this.router.url },
                });
              }
            }
            throw apiError;
          },
        )
        .finally(() => {
          this.inflight = null;
        });
    }
    return this.inflight;
  }

  /** Current token if it is not about to expire, otherwise a refreshed one. */
  async ensureFreshToken(): Promise<string> {
    const token = this.tokens.access();
    if (token && !isExpiring(token, this.now())) return token;
    return this.refresh();
  }

  private setSession(response: AuthResponse): void {
    this.tokens.set(response.accessToken);
    this._user.set(response.user);
    this._status.set('authenticated');
    this._tokenIssued.next(response.accessToken);
  }

  private clearSession(): void {
    this.tokens.clear();
    this._user.set(null);
    this._status.set('anonymous');
  }
}
