import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { toApiError } from '../../core/api/api-error';
import { AuthService } from '../../core/auth/auth.service';
import { safeReturnUrl } from '../../core/auth/auth.guard';
import { applyServerErrors, serverError } from '../../shared/form-errors';

@Component({
  selector: 'app-login-page',
  imports: [ReactiveFormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page auth">
      <form class="card" [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <h1>Sign in to Stint</h1>
        @if (formError(); as message) {
          <div class="alert error" role="alert">{{ message }}</div>
        }
        <div class="field">
          <label for="email">Email</label>
          <input id="email" type="email" formControlName="email" autocomplete="username" />
          @if (form.controls.email.touched && form.controls.email.invalid) {
            <span class="field-error">{{ emailError() }}</span>
          }
        </div>
        <div class="field">
          <label for="password">Password</label>
          <input
            id="password"
            type="password"
            formControlName="password"
            autocomplete="current-password"
          />
          @if (form.controls.password.touched && form.controls.password.invalid) {
            <span class="field-error">Enter your password.</span>
          }
        </div>
        <div class="row">
          <button class="btn primary" type="submit" [disabled]="busy()">
            {{ busy() ? 'Signing in…' : 'Sign in' }}
          </button>
          <a routerLink="/register">Create an account</a>
        </div>
      </form>
    </main>
  `,
  styles: `
    .auth {
      max-width: 26rem;
      padding-top: var(--space-8);
    }
  `,
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder).nonNullable;

  /** Bound from the `?returnUrl=` query parameter. */
  readonly returnUrl = input<string>();

  protected readonly busy = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly form = this.fb.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });

  protected emailError(): string {
    const control = this.form.controls.email;
    return (
      serverError(control) ??
      (control.hasError('required') ? 'Enter your email.' : 'Enter a valid email.')
    );
  }

  protected async submit(): Promise<void> {
    this.formError.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.busy.set(true);
    try {
      await this.auth.login(this.form.getRawValue());
      await this.router.navigateByUrl(safeReturnUrl(this.returnUrl()) ?? '/');
    } catch (error) {
      const apiError = toApiError(error);
      this.formError.set(
        apiError.hasCode('INVALID_CREDENTIALS')
          ? 'Wrong email or password.'
          : applyServerErrors(this.form, apiError),
      );
    } finally {
      this.busy.set(false);
    }
  }
}
