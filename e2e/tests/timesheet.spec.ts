import { readFile } from 'node:fs/promises';
import { createEntryViaApi, createProjectViaApi, registerViaApi } from '../support/api';
import { mondayOf, newProjectName, todayIso } from '../support/data';
import { expect, test } from '../support/fixtures';

/** A fixed past Monday: keeps painted entries clear of whatever slot the timer books "now". */
const PAINT_DATE = '2025-03-10';

test.describe('happy paths', () => {
  test('register → project → paint → timer → week totals → CSV export', async ({
    page,
    auth,
    shell,
    dock,
    projects,
    day,
    week,
    exporter,
    user,
  }) => {
    const project = newProjectName('Journey');

    await test.step('register, create a project', async () => {
      await auth.register(user);
      await shell.goTo('Projects');
      await projects.create(project, 'ACME');
    });

    await test.step('paint time with the keyboard and the mouse', async () => {
      await day.goto(PAINT_DATE);
      await day.choosePaintProject(project);

      await day.paintWithKeyboard(4); // 08:00–09:00
      await expect(day.entryByTime('08:00–09:00')).toBeVisible();
      await day.expectTotal('1:00 h');

      await day.paintWithMouse(40, 42); // 10:00–10:45
      await expect(day.entryByTime('10:00–10:45')).toBeVisible();
      await day.expectTotal('1:45 h');
    });

    await test.step('the week summary adds it up', async () => {
      await week.goto(mondayOf(PAINT_DATE));
      await week.expectTotal('1:45 h');
      await expect(week.byProject(project)).toContainText('1:45 h');
    });

    await test.step('start and stop the timer', async () => {
      await dock.start(project, 'timer work');
      await dock.stop();

      await day.goto(todayIso());
      await expect(day.entries(project)).toHaveCount(1);
      await expect(day.entries(project)).toHaveAccessibleName(/timer work/);
      await day.expectTotal('0:15 h');
    });

    await test.step('export the current month as CSV (UTF-8 BOM)', async () => {
      await shell.goTo('Export');
      const download = await exporter.download('CSV');
      expect(download.suggestedFilename()).toMatch(/\.csv$/);

      const path = await download.path();
      const bytes = await readFile(path);
      expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
      const text = bytes.toString('utf8').replace(/^﻿/, '');
      expect(text).toContain(project);
      expect(text).toContain('timer work');
    });

    await expect(page).not.toHaveURL(/\/login/);
  });

  test('log in again after registering shows the same data', async ({ auth, shell, projects, user }) => {
    const project = newProjectName('Persist');
    await auth.register(user);
    await shell.goTo('Projects');
    await projects.create(project);
    await shell.signOut();

    await auth.login(user);
    await shell.goTo('Projects');
    await expect(projects.item(project)).toBeVisible();
  });

  test('a booked entry can be edited and deleted', async ({ auth, shell, projects, day, user }) => {
    const project = newProjectName('Edit');
    await auth.register(user);
    await shell.goTo('Projects');
    await projects.create(project);

    await day.goto(PAINT_DATE);
    await day.choosePaintProject(project);
    await day.paintWithKeyboard(2); // 08:00–08:30
    const entry = day.entryByTime('08:00–08:30');
    await expect(entry).toBeVisible();

    await day.openEditor(entry);
    await day.editor.getByLabel('End').selectOption({ label: '09:00' });
    await day.editor.getByLabel('Note').fill('edited note');
    await day.editor.getByRole('button', { name: 'Save' }).click();
    await expect(day.editor).toBeHidden();
    await day.expectTotal('1:00 h');

    await day.deleteFocusedEntry(day.entryByTime('08:00–09:00'));
    await expect(day.entries()).toHaveCount(0);
  });
});

test.describe('alternative flows', () => {
  test('moving an entry onto another one is rejected', async ({ auth, shell, projects, day, user }) => {
    const project = newProjectName('Overlap');
    await auth.register(user);
    await shell.goTo('Projects');
    await projects.create(project);

    await day.goto(PAINT_DATE);
    await day.choosePaintProject(project);
    await day.paintWithKeyboard(4); // 08:00–09:00
    await day.paintWithKeyboard(4, 40); // 10:00–11:00
    await expect(day.entries()).toHaveCount(2);

    await day.openEditor(day.entryByTime('10:00–11:00'));
    await day.editor.getByLabel('Start').selectOption({ label: '08:30' });
    await day.editor.getByRole('button', { name: 'Save' }).click();

    await expect(day.editor.getByRole('alert')).toContainText('overlaps another entry');
    await day.editor.getByRole('button', { name: 'Cancel' }).click();
    await day.expectTotal('2:00 h');
  });

  test('the API refuses an overlapping entry with ENTRY_OVERLAP', async ({ request, user }) => {
    const session = await registerViaApi(request, user);
    const projectId = await createProjectViaApi(request, session, newProjectName('Api'));

    const first = await createEntryViaApi(request, session, {
      projectId,
      date: PAINT_DATE,
      startMinute: 480,
      durationMinutes: 60,
    });
    expect(first.status()).toBe(201);

    const clash = await createEntryViaApi(request, session, {
      projectId,
      date: PAINT_DATE,
      startMinute: 510,
      durationMinutes: 60,
    });
    expect(clash.status()).toBe(409);
    expect(clash.headers()['content-type']).toContain('application/problem+json');
    expect(((await clash.json()) as { code: string }).code).toBe('ENTRY_OVERLAP');
  });

  test('the timer cannot start without a project', async ({ auth, dock, user }) => {
    await auth.register(user);
    await expect(dock.startButton).toBeDisabled();
  });

  test('discarding a running timer books nothing', async ({ auth, shell, dock, projects, day, user }) => {
    const project = newProjectName('Discard');
    await auth.register(user);
    await shell.goTo('Projects');
    await projects.create(project);

    await dock.start(project);
    await dock.discardButton.click();
    await dock.expectIdle();

    await day.goto(todayIso());
    await expect(day.entries()).toHaveCount(0);
  });

  test('a running timer survives a reload', async ({ page, auth, shell, dock, projects, user }) => {
    const project = newProjectName('Reload');
    await auth.register(user);
    await shell.goTo('Projects');
    await projects.create(project);
    await dock.start(project);

    await page.reload();
    await dock.expectRunning(project);
  });

  test('an archived project disappears from the pickers', async ({ page, auth, shell, dock, projects, user }) => {
    const project = newProjectName('Archive');
    await auth.register(user);
    await shell.goTo('Projects');
    await projects.create(project);
    await projects.item(project).getByRole('button', { name: 'Archive' }).click();
    await expect(projects.item(project)).toBeHidden();

    await page.getByRole('link', { name: 'Day' }).click();
    await expect(dock.region.getByLabel('Project', { exact: true }).locator('option', { hasText: project })).toHaveCount(0);
  });
});
