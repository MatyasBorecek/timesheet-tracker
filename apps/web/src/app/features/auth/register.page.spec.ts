import type { MockInstance } from 'vitest';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AuthResponse, provideApiConfiguration } from '../../core/api/generated';
import { AuthService } from '../../core/auth/auth.service';
import { RegisterPage } from './register.page';

const authResponse: AuthResponse = {
  accessToken: 'header.payload.sig',
  expiresIn: 900,
  tokenType: 'Bearer',
  user: {
    id: 'u1',
    email: 'ada@example.com',
    displayName: 'Ada',
    weeklyTargetMinutes: 2400,
    createdAt: '2026-01-01T00:00:00Z',
  },
};

describe('RegisterPage', () => {
  let fixture: ComponentFixture<RegisterPage>;
  let http: HttpTestingController;
  let navigateByUrl: MockInstance<Router['navigateByUrl']>;
  let root: HTMLElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideApiConfiguration('/api/v1'),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    navigateByUrl = vi
      .spyOn(TestBed.inject(Router), 'navigateByUrl')
      .mockImplementation(() => Promise.resolve(true));
    fixture = TestBed.createComponent(RegisterPage);
    root = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    await fixture.whenStable();
  });

  afterEach(() => http.verify());

  async function settle(): Promise<void> {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  }

  const submitButton = (): HTMLButtonElement =>
    root.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const registerRequest = () =>
    http.expectOne((r) => r.method === 'POST' && r.url === '/api/v1/auth/register');

  function fill(displayName: string, email: string, password: string): void {
    for (const [id, value] of [
      ['displayName', displayName],
      ['email', email],
      ['password', password],
    ]) {
      const el = root.querySelector<HTMLInputElement>(`#${id}`)!;
      el.value = value;
      el.dispatchEvent(new Event('input'));
    }
  }

  const fieldErrors = (): string[] =>
    Array.from(root.querySelectorAll('.field-error')).map((e) => e.textContent?.trim() ?? '');

  it('does not send a request for an empty form', async () => {
    submitButton().click();
    await settle();

    http.expectNone('/api/v1/auth/register');
    expect(fieldErrors()).toEqual([
      'Enter your name.',
      'Enter a valid email.',
      'Password must be 10–128 characters.',
    ]);
  });

  it('rejects a password shorter than 10 characters', async () => {
    fill('Ada', 'ada@example.com', 'short');
    submitButton().click();
    await settle();

    http.expectNone('/api/v1/auth/register');
    expect(fieldErrors()).toEqual(['Password must be 10–128 characters.']);
  });

  it('creates the account, signs in and navigates home', async () => {
    fill('Ada', 'ada@example.com', 'long enough password');
    submitButton().click();
    const req = registerRequest();
    expect(req.request.body).toEqual({
      displayName: 'Ada',
      email: 'ada@example.com',
      password: 'long enough password',
    });
    req.flush(authResponse, { status: 201, statusText: 'Created' });
    await vi.waitFor(() => expect(navigateByUrl).toHaveBeenCalledWith('/'));

    expect(TestBed.inject(AuthService).isAuthenticated()).toBe(true);
  });

  it('shows EMAIL_TAKEN on the email field', async () => {
    fill('Ada', 'ada@example.com', 'long enough password');
    submitButton().click();
    registerRequest().flush(
      { type: 'about:blank', title: 'Conflict', status: 409, code: 'EMAIL_TAKEN' },
      { status: 409, statusText: 'Conflict' },
    );
    await settle();

    expect(fieldErrors()).toEqual(['This email is already registered.']);
    expect(root.querySelector('.alert')).toBeNull();
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('maps VALIDATION_FAILED field errors onto the matching controls', async () => {
    fill('Ada', 'ada@example.com', 'long enough password');
    submitButton().click();
    registerRequest().flush(
      {
        type: 'about:blank',
        title: 'Validation failed',
        status: 400,
        code: 'VALIDATION_FAILED',
        errors: [{ field: 'password', message: 'Too common.' }],
      },
      { status: 400, statusText: 'Bad Request' },
    );
    await settle();

    expect(fieldErrors()).toContain('Too common.');
  });

  it('shows a form-level alert for unexpected failures', async () => {
    fill('Ada', 'ada@example.com', 'long enough password');
    submitButton().click();
    registerRequest().flush(null, { status: 0, statusText: '' });
    await settle();

    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Cannot reach the server');
    expect(submitButton().disabled).toBe(false);
  });
});
