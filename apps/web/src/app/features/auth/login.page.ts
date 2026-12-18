import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  signal,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { toApiError } from '../../core/api/api-error';
import { AuthService } from '../../core/auth/auth.service';
import { safeReturnUrl } from '../../core/auth/auth.guard';
import { applyServerErrors, focusFirstInvalid, serverError } from '../../shared/form-errors';
import { IconComponent } from '../../shared/ui/icon.component';
import { AuthBrandComponent } from './auth-brand.component';

@Component({
  selector: 'app-login-page',
  imports: [ReactiveFormsModule, RouterLink, IconComponent, AuthBrandComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="auth">
      <app-auth-brand />
      <section class="auth-form">
        <form
          class="card reveal"
          [formGroup]="form"
          (ngSubmit)="submit()"
          novalidate
          aria-labelledby="auth-h"
        >
          <div>
            <p class="eyebrow">Welcome back</p>
            <h1 id="auth-h">Sign in to Stint</h1>
          </div>
          @if (formError(); as message) {
            <div class="banner" role="alert">
              <app-icon name="alert" />
              <p>{{ message }}</p>
            </div>
          }
          <div class="field">
            <label for="email">Email</label>
            <input
              id="email"
              class="st-input"
              type="email"
              formControlName="email"
              autocomplete="username"
              [attr.aria-invalid]="showError('email')"
              [attr.aria-describedby]="showError('email') ? 'email-err' : null"
            />
            @if (showError('email')) {
              <span class="err" id="email-err">{{ emailError() }}</span>
            }
          </div>
          <div class="field">
            <label for="password">Password</label>
            <div class="pwrap">
              <input
                id="password"
                class="st-input"
                [type]="reveal() ? 'text' : 'password'"
                formControlName="password"
                autocomplete="current-password"
                [attr.aria-invalid]="showError('password')"
                [attr.aria-describedby]="showError('password') ? 'password-err' : null"
              />
              <button
                type="button"
                aria-label="Show characters"
                [attr.aria-pressed]="reveal()"
                (click)="reveal.set(!reveal())"
              >
                <app-icon [name]="reveal() ? 'eyeoff' : 'eye'" [size]="18" />
              </button>
            </div>
            @if (showError('password')) {
              <span class="err" id="password-err">Enter your password.</span>
            }
          </div>
          <button
            class="st-btn primary lg"
            type="submit"
            [attr.aria-disabled]="busy() || null"
            [attr.aria-busy]="busy() || null"
          >
            {{ busy() ? 'Signing in…' : 'Sign in' }}
          </button>
          <p class="help">
            New to Stint? <a class="lnk" routerLink="/register">Create an account</a>
          </p>
        </form>
      </section>
    </main>
  `,
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly fb = inject(FormBuilder).nonNullable;

  /** Bound from the `?returnUrl=` query parameter. */
  readonly returnUrl = input<string>();

  protected readonly busy = signal(false);
  protected readonly reveal = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly form = this.fb.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });

  protected showError(field: 'email' | 'password'): boolean {
    const control = this.form.controls[field];
    return control.touched && control.invalid;
  }

  protected emailError(): string {
    const control = this.form.controls.email;
    return (
      serverError(control) ??
      (control.hasError('required') ? 'Enter your email.' : 'Enter a valid email.')
    );
  }

  protected async submit(): Promise<void> {
    // The button stays focusable while busy (aria-disabled), so guard against a second submit.
    if (this.busy()) return;
    this.formError.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      focusFirstInvalid(this.form, this.host.nativeElement);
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
