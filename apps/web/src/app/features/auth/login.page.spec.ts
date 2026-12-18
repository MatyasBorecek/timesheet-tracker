import type { MockInstance } from 'vitest';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AuthResponse, provideApiConfiguration } from '../../core/api/generated';
import { AuthService } from '../../core/auth/auth.service';
import { LoginPage } from './login.page';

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

describe('LoginPage', () => {
  let fixture: ComponentFixture<LoginPage>;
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
    fixture = TestBed.createComponent(LoginPage);
    root = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    await fixture.whenStable();
  });

  afterEach(() => http.verify());

  const input = (id: string): HTMLInputElement => root.querySelector<HTMLInputElement>(`#${id}`)!;
  async function settle(): Promise<void> {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  }

  const submitButton = (): HTMLButtonElement =>
    root.querySelector<HTMLButtonElement>('button[type="submit"]')!;

  function fill(email: string, password: string): void {
    for (const [id, value] of [
      ['email', email],
      ['password', password],
    ]) {
      const el = input(id);
      el.value = value;
      el.dispatchEvent(new Event('input'));
    }
  }

  const loginRequest = () =>
    http.expectOne((r) => r.method === 'POST' && r.url === '/api/v1/auth/login');

  it('renders the sign-in form with a link to registration', () => {
    expect(root.querySelector('h1')?.textContent).toContain('Sign in to Stint');
    expect(root.querySelector('a[href="/register"]')).not.toBeNull();
  });

  it('toggles password visibility with an accessible pressed button', async () => {
    const toggle = root.querySelector<HTMLButtonElement>('.pwrap button')!;
    expect(toggle.getAttribute('aria-label')).toBe('Show characters');
    expect(input('password').type).toBe('password');

    toggle.click();
    await settle();

    expect(toggle.getAttribute('aria-label')).toBe('Show characters');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(input('password').type).toBe('text');
  });

  it('marks invalid fields and links them to their error message', async () => {
    submitButton().click();
    await settle();

    expect(input('email').getAttribute('aria-invalid')).toBe('true');
    expect(input('email').getAttribute('aria-describedby')).toBe('email-err');
    expect(root.querySelector('#email-err')?.textContent).toBe('Enter your email.');
  });

  it('moves focus to the first invalid field on a failed submit', async () => {
    document.body.appendChild(root);
    try {
      fill('ada@example.com', '');
      submitButton().click();
      await settle();
      expect(document.activeElement).toBe(input('password'));
    } finally {
      root.remove();
    }
  });

  it('does not send a request and shows field errors when the form is empty', async () => {
    submitButton().click();
    await settle();

    http.expectNone('/api/v1/auth/login');
    const errors = Array.from(root.querySelectorAll('.err')).map((e) => e.textContent);
    expect(errors).toEqual(['Enter your email.', 'Enter your password.']);
  });

  it('rejects a malformed email without a request', async () => {
    fill('not-an-email', 'secret');
    submitButton().click();
    await settle();

    http.expectNone('/api/v1/auth/login');
    expect(root.querySelector('.err')?.textContent).toBe('Enter a valid email.');
  });

  it('shows a friendly message on INVALID_CREDENTIALS', async () => {
    fill('ada@example.com', 'wrong-password');
    submitButton().click();
    loginRequest().flush(
      { type: 'about:blank', title: 'Unauthorized', status: 401, code: 'INVALID_CREDENTIALS' },
      { status: 401, statusText: 'Unauthorized' },
    );
    await settle();

    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Wrong email or password.');
    expect(navigateByUrl).not.toHaveBeenCalled();
    expect(submitButton().disabled).toBe(false);
  });

  it('shows the server message for other failures', async () => {
    fill('ada@example.com', 'secret');
    submitButton().click();
    loginRequest().flush(
      {
        type: 'about:blank',
        title: 'Internal',
        status: 500,
        code: 'INTERNAL',
        detail: 'Try later',
      },
      { status: 500, statusText: 'Server Error' },
    );
    await settle();

    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Try later');
  });

  it('posts the credentials, signs in and navigates home', async () => {
    fill('ada@example.com', 'correct horse');
    submitButton().click();
    const req = loginRequest();
    expect(req.request.body).toEqual({ email: 'ada@example.com', password: 'correct horse' });
    fixture.detectChanges();
    // aria-disabled keeps the button focusable while busy; a second click sends nothing.
    expect(submitButton().getAttribute('aria-disabled')).toBe('true');
    expect(submitButton().getAttribute('aria-busy')).toBe('true');
    expect(submitButton().textContent).toContain('Signing in');
    submitButton().click();
    http.expectNone('/api/v1/auth/login');

    req.flush(authResponse);
    await vi.waitFor(() => expect(navigateByUrl).toHaveBeenCalledWith('/'));

    expect(TestBed.inject(AuthService).isAuthenticated()).toBe(true);
  });

  it('navigates to a safe returnUrl after sign-in', async () => {
    fixture.componentRef.setInput('returnUrl', '/week/2026-03-09');
    fill('ada@example.com', 'secret');
    submitButton().click();
    loginRequest().flush(authResponse);
    await vi.waitFor(() => expect(navigateByUrl).toHaveBeenCalledWith('/week/2026-03-09'));
  });

  it.each(['//evil.example.com', 'https://evil.example.com', '\\\\evil'])(
    'ignores the unsafe returnUrl %s',
    async (returnUrl) => {
      fixture.componentRef.setInput('returnUrl', returnUrl);
      fill('ada@example.com', 'secret');
      submitButton().click();
      loginRequest().flush(authResponse);
      await vi.waitFor(() => expect(navigateByUrl).toHaveBeenCalledWith('/'));
    },
  );
});
