import { expect, type Locator, type Page } from '@playwright/test';
import type { TestUser } from '../support/data';

/** Login + register screens. */
export class AuthPage {
  readonly email: Locator;
  readonly password: Locator;
  readonly name: Locator;
  readonly error: Locator;
  readonly duplicateEmailError: Locator;

  constructor(private readonly page: Page) {
    this.email = page.getByLabel('Email');
    this.password = page.getByLabel('Password');
    this.name = page.getByLabel('Name');
    this.error = page.getByRole('alert');
    this.duplicateEmailError = page.getByText('This email is already registered.');
  }

  async gotoLogin(): Promise<void> {
    await this.page.goto('/login');
    await expect(this.page.getByRole('heading', { name: 'Sign in to Stint' })).toBeVisible();
  }

  async gotoRegister(): Promise<void> {
    await this.page.goto('/register');
    await expect(this.page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  }

  /** Fills and submits the register form; does not wait for the outcome. */
  async submitRegister(user: TestUser): Promise<void> {
    await this.name.fill(user.name);
    await this.email.fill(user.email);
    await this.password.fill(user.password);
    await this.page.getByRole('button', { name: 'Create account' }).click();
  }

  /** Registers a fresh account and waits until the app shell is shown. */
  async register(user: TestUser): Promise<void> {
    await this.gotoRegister();
    await this.submitRegister(user);
    await expect(this.page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  }

  /** Fills and submits the login form; does not wait for the outcome. */
  async submitLogin(email: string, password: string): Promise<void> {
    await this.email.fill(email);
    await this.password.fill(password);
    await this.page.getByRole('button', { name: 'Sign in' }).click();
  }

  async login(user: TestUser): Promise<void> {
    await this.gotoLogin();
    await this.submitLogin(user.email, user.password);
    await expect(this.page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  }
}
