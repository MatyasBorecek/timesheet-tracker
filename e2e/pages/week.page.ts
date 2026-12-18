import { expect, type Locator, type Page } from '@playwright/test';

export class WeekPage {
  readonly total: Locator;

  constructor(private readonly page: Page) {
    this.total = page.getByTestId('week-total');
  }

  async goto(monday?: string): Promise<void> {
    await this.page.goto(monday ? `/week/${monday}` : '/week');
    await expect(this.page.getByRole('heading', { level: 1, name: /^Week of/ })).toBeVisible();
  }

  async expectTotal(text: string): Promise<void> {
    await expect(this.total).toHaveText(text);
  }

  /** The "By project" section lists each project with its hours. */
  byProject(project: string): Locator {
    return this.page.getByRole('listitem').filter({ hasText: project });
  }
}
