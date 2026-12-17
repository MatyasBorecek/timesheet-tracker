import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { toApiError } from '../../core/api/api-error';
import { AuthService } from '../../core/auth/auth.service';
import { applyServerErrors, serverError } from '../../shared/form-errors';

@Component({
  selector: 'app-register-page',
  imports: [ReactiveFormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page auth">
      <form class="card" [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <h1>Create your account</h1>
        @if (formError(); as message) {
          <div class="alert error" role="alert">{{ message }}</div>
        }
        <div class="field">
          <label for="displayName">Name</label>
          <input id="displayName" formControlName="displayName" autocomplete="name" />
          @if (form.controls.displayName.touched && form.controls.displayName.invalid) {
            <span class="field-error">{{ message('displayName', 'Enter your name.') }}</span>
          }
        </div>
        <div class="field">
          <label for="email">Email</label>
          <input id="email" type="email" formControlName="email" autocomplete="username" />
          @if (form.controls.email.touched && form.controls.email.invalid) {
            <span class="field-error">{{ message('email', 'Enter a valid email.') }}</span>
          }
        </div>
        <div class="field">
          <label for="password">Password</label>
          <input
            id="password"
            type="password"
            formControlName="password"
            autocomplete="new-password"
          />
          <span class="muted">At least 10 characters.</span>
          @if (form.controls.password.touched && form.controls.password.invalid) {
            <span class="field-error">{{
              message('password', 'Password must be 10–128 characters.')
            }}</span>
          }
        </div>
        <div class="row">
          <button class="btn primary" type="submit" [disabled]="busy()">
            {{ busy() ? 'Creating…' : 'Create account' }}
          </button>
          <a routerLink="/login">I already have an account</a>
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
export class RegisterPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder).nonNullable;

  protected readonly busy = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly form = this.fb.group({
    displayName: ['', [Validators.required, Validators.maxLength(60)]],
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    password: ['', [Validators.required, Validators.minLength(10), Validators.maxLength(128)]],
  });

  protected message(field: 'displayName' | 'email' | 'password', fallback: string): string {
    return serverError(this.form.controls[field]) ?? fallback;
  }

  protected async submit(): Promise<void> {
    this.formError.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.busy.set(true);
    try {
      await this.auth.register(this.form.getRawValue());
      await this.router.navigateByUrl('/');
    } catch (error) {
      const apiError = toApiError(error);
      if (apiError.hasCode('EMAIL_TAKEN')) {
        this.form.controls.email.setErrors({ server: 'This email is already registered.' });
        this.form.controls.email.markAsTouched();
      } else {
        this.formError.set(applyServerErrors(this.form, apiError));
      }
    } finally {
      this.busy.set(false);
    }
  }
}
