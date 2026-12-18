import { expect, type Locator, type Page } from '@playwright/test';

export class ProjectsPage {
  constructor(private readonly page: Page) {}

  async goto(): Promise<void> {
    await this.page.goto('/projects');
    await expect(this.page.getByRole('heading', { name: 'Projects', level: 1 })).toBeVisible();
  }

  async create(name: string, client?: string): Promise<void> {
    await this.page.getByLabel('Name', { exact: true }).fill(name);
    if (client) await this.page.getByLabel('Client', { exact: true }).fill(client);
    await this.page.getByRole('button', { name: 'Add project' }).click();
    await expect(this.item(name)).toBeVisible();
  }

  item(name: string): Locator {
    return this.page.getByRole('listitem').filter({ has: this.page.getByText(name, { exact: true }) });
  }
}
