import { expect, type Locator, type Page } from '@playwright/test';

/** Authenticated app shell: main navigation, sign-out, connection indicator. */
export class ShellPage {
  readonly nav: Locator;
  readonly signOutButton: Locator;

  constructor(private readonly page: Page) {
    this.nav = page.getByRole('navigation', { name: 'Main' });
    this.signOutButton = page.getByRole('button', { name: 'Sign out' });
  }

  async goTo(section: 'Day' | 'Week' | 'Projects' | 'Export'): Promise<void> {
    await this.nav.getByRole('link', { name: section }).click();
  }

  async signOut(): Promise<void> {
    await this.signOutButton.click();
    await expect(this.page.getByRole('heading', { name: 'Sign in to Stint' })).toBeVisible();
  }

  async expectSignedIn(displayName: string): Promise<void> {
    await expect(this.signOutButton).toBeVisible();
    await expect(this.page.getByText(displayName)).toBeVisible();
  }
}
