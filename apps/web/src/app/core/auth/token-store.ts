import { Injectable, signal } from '@angular/core';

/** Holds the access token in memory only (never localStorage) — see ADR 0004. */
@Injectable({ providedIn: 'root' })
export class TokenStore {
  private readonly _access = signal<string | null>(null);
  readonly access = this._access.asReadonly();

  set(token: string): void {
    this._access.set(token);
  }

  clear(): void {
    this._access.set(null);
  }
}
