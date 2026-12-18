import { expect, type Download, type Page } from '@playwright/test';

export class ExportPage {
  constructor(private readonly page: Page) {}

  async goto(): Promise<void> {
    await this.page.goto('/export');
    await expect(this.page.getByRole('heading', { name: 'Export', level: 1 })).toBeVisible();
  }

  async download(format: 'CSV' | 'JSON' = 'CSV'): Promise<Download> {
    await this.page.getByLabel('Format').selectOption({ label: format });
    const [download] = await Promise.all([
      this.page.waitForEvent('download'),
      this.page.getByRole('button', { name: 'Download' }).click(),
    ]);
    return download;
  }
}
