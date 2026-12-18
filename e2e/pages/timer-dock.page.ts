import { expect, type Locator, type Page } from '@playwright/test';

/** The timer dock shown on every authenticated screen. */
export class TimerDock {
  readonly region: Locator;
  readonly startButton: Locator;
  readonly stopButton: Locator;
  readonly discardButton: Locator;
  readonly clock: Locator;

  constructor(page: Page) {
    this.region = page.getByRole('region', { name: 'Timer' });
    this.startButton = this.region.getByRole('button', { name: 'Start' });
    this.stopButton = this.region.getByRole('button', { name: 'Stop' });
    this.discardButton = this.region.getByRole('button', { name: 'Discard' });
    this.clock = this.region.getByRole('timer');
  }

  async start(project: string, note?: string): Promise<void> {
    await this.region.getByLabel('Project', { exact: true }).selectOption({ label: project });
    if (note) await this.region.getByLabel('Note', { exact: true }).fill(note);
    await this.startButton.click();
    await this.expectRunning();
  }

  async stop(): Promise<void> {
    await this.stopButton.click();
    await this.expectIdle();
  }

  async expectRunning(project?: string): Promise<void> {
    await expect(this.stopButton).toBeVisible();
    await expect(this.clock).toBeVisible();
    if (project) await expect(this.region.getByLabel('Timer project')).toContainText(project);
  }

  async expectIdle(): Promise<void> {
    await expect(this.startButton).toBeVisible();
    await expect(this.stopButton).toBeHidden();
  }
}
