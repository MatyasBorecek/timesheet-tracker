import { ChangeDetectionStrategy, Component, ElementRef, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { toApiError } from '../../core/api/api-error';
import { AuthService } from '../../core/auth/auth.service';
import { applyServerErrors, focusFirstInvalid, serverError } from '../../shared/form-errors';
import { IconComponent } from '../../shared/ui/icon.component';
import { AuthBrandComponent } from './auth-brand.component';

type Field = 'displayName' | 'email' | 'password';

@Component({
  selector: 'app-register-page',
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
            <p class="eyebrow">Create account</p>
            <h1 id="auth-h">Create your account</h1>
          </div>
          @if (formError(); as message) {
            <div class="banner" role="alert">
              <app-icon name="alert" />
              <p>{{ message }}</p>
            </div>
          }
          <div class="field">
            <label for="displayName">Name</label>
            <input
              id="displayName"
              class="st-input"
              formControlName="displayName"
              autocomplete="name"
              [attr.aria-invalid]="showError('displayName')"
              [attr.aria-describedby]="showError('displayName') ? 'displayName-err' : null"
            />
            @if (showError('displayName')) {
              <span class="err" id="displayName-err">{{
                message('displayName', 'Enter your name.')
              }}</span>
            }
          </div>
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
              <span class="err" id="email-err">{{ message('email', 'Enter a valid email.') }}</span>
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
                autocomplete="new-password"
                [attr.aria-invalid]="showError('password')"
                [attr.aria-describedby]="
                  showError('password') ? 'password-hint password-err' : 'password-hint'
                "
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
            <ul class="checks" id="password-hint">
              <li [class.ok]="longEnough()">
                <app-icon [name]="longEnough() ? 'check' : 'clock'" [size]="14" />
                At least 10 characters.
              </li>
            </ul>
            @if (showError('password')) {
              <span class="err" id="password-err">{{
                message('password', 'Password must be 10–128 characters.')
              }}</span>
            }
          </div>
          <button
            class="st-btn primary lg"
            type="submit"
            [attr.aria-disabled]="busy() || null"
            [attr.aria-busy]="busy() || null"
          >
            {{ busy() ? 'Creating…' : 'Create account' }}
          </button>
          <p class="help">
            Already booking time? <a class="lnk" routerLink="/login">I already have an account</a>
          </p>
        </form>
      </section>
    </main>
  `,
})
export class RegisterPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly fb = inject(FormBuilder).nonNullable;

  protected readonly busy = signal(false);
  protected readonly reveal = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly form = this.fb.group({
    displayName: ['', [Validators.required, Validators.maxLength(60)]],
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    password: ['', [Validators.required, Validators.minLength(10), Validators.maxLength(128)]],
  });
  protected readonly longEnough = toSignal(
    this.form.controls.password.valueChanges.pipe(map((value) => value.length >= 10)),
    { initialValue: false },
  );

  protected showError(field: Field): boolean {
    const control = this.form.controls[field];
    return control.touched && control.invalid;
  }

  protected message(field: Field, fallback: string): string {
    return serverError(this.form.controls[field]) ?? fallback;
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
