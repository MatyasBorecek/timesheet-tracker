import { expect, type Locator, type Page } from '@playwright/test';

/** Day view: 15-minute grid, painting, entry editor. */
export class DayPage {
  readonly grid: Locator;
  readonly total: Locator;
  readonly paintProject: Locator;
  readonly editor: Locator;
  readonly alert: Locator;
  /** Where the grid cursor is after the last keyboard action (it starts at 08:00 on load). */
  private cursor = 32;

  constructor(private readonly page: Page) {
    this.grid = page.getByRole('application', { name: /^Day grid/ });
    this.total = page.getByTestId('day-total');
    this.paintProject = page.getByLabel('Paint with');
    this.editor = page.getByRole('form', { name: 'Edit entry' });
    this.alert = page.getByRole('alert');
  }

  async goto(date?: string): Promise<void> {
    await this.page.goto(date ? `/day/${date}` : '/day');
    await expect(this.grid).toBeVisible();
    this.cursor = 32;
  }

  async choosePaintProject(project: string): Promise<void> {
    await this.paintProject.selectOption({ label: project });
  }

  /**
   * Paints `slots` 15-minute slots with the keyboard, starting at slot `fromSlot` (0 = 00:00, 32 = 08:00).
   * The grid cursor persists between commits and starts at 08:00 after every page load, so we track it.
   */
  async paintWithKeyboard(slots: number, fromSlot = this.cursor): Promise<void> {
    await this.grid.focus();
    const key = fromSlot >= this.cursor ? 'ArrowDown' : 'ArrowUp';
    for (let i = 0; i < Math.abs(fromSlot - this.cursor); i++) await this.page.keyboard.press(key);
    await this.page.keyboard.press('Enter');
    for (let i = 1; i < slots; i++) await this.page.keyboard.press('ArrowDown');
    await this.page.keyboard.press('Enter');
    this.cursor = fromSlot + slots - 1;
  }

  /**
   * Paints by dragging the pointer over slots `fromSlot`..`toSlot` (inclusive, 0 = 00:00, 32 = 08:00).
   * Playwright scrolls the grid as needed; positions are the vertical middle of each slot.
   */
  async paintWithMouse(fromSlot: number, toSlot: number): Promise<void> {
    const box = await this.grid.boundingBox();
    if (!box) throw new Error('day grid is not rendered');
    const slotHeight = box.height / 96;
    const x = box.width / 2;
    await this.grid.dragTo(this.grid, {
      sourcePosition: { x, y: slotHeight * (fromSlot + 0.5) },
      targetPosition: { x, y: slotHeight * (toSlot + 0.5) },
    });
  }

  /** Entry blocks, optionally narrowed to a project name. */
  entries(project?: string): Locator {
    const all = this.page.getByRole('button', { name: /Press Enter to edit/ });
    return project ? all.filter({ hasText: project }) : all;
  }

  entryByTime(range: string): Locator {
    return this.page.getByRole('button', { name: new RegExp(`${range}.*Press Enter to edit`) });
  }

  async expectTotal(text: string): Promise<void> {
    await expect(this.total).toHaveText(text);
  }

  async openEditor(entry: Locator): Promise<void> {
    await entry.click();
    await expect(this.editor).toBeVisible();
  }

  /**
   * Changes End/Note of the (only) entry of the day through the inline editor and saves; `resultTime` is the
   * label the entry must show afterwards (e.g. '08:00–09:00'). The editor resets its form whenever the entry
   * object is replaced, and the server echoes our own write over the WebSocket shortly after painting, which can
   * wipe input typed in the meantime (web bug: EntryEditorComponent resets its form on every entry replacement). So retry the whole sequence until the saved
   * entry has the expected time.
   */
  async editSingleEntry(change: { end: string; note: string; resultTime: string }): Promise<void> {
    await expect(async () => {
      if (!(await this.editor.isVisible())) await this.entries().first().click();
      await expect(this.editor).toBeVisible();
      await expect(this.editor.getByRole('button', { name: 'Save' })).toBeEnabled();
      await this.editor.getByLabel('End').selectOption({ label: change.end });
      await this.editor.getByLabel('Note').fill(change.note);
      await this.editor.getByRole('button', { name: 'Save' }).click();
      await expect(this.editor).toBeHidden({ timeout: 3_000 });
      await expect(this.entryByTime(change.resultTime)).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 20_000 });
  }

  async deleteFocusedEntry(entry: Locator): Promise<void> {
    await entry.focus();
    await this.page.keyboard.press('Delete');
  }
}
