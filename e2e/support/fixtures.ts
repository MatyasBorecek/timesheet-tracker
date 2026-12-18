import { test as base } from '@playwright/test';
import { AuthPage } from '../pages/auth.page';
import { DayPage } from '../pages/day.page';
import { ExportPage } from '../pages/export.page';
import { ProjectsPage } from '../pages/projects.page';
import { ShellPage } from '../pages/shell.page';
import { TimerDock } from '../pages/timer-dock.page';
import { WeekPage } from '../pages/week.page';
import { newUser, type TestUser } from './data';

interface Fixtures {
  user: TestUser;
  auth: AuthPage;
  shell: ShellPage;
  dock: TimerDock;
  projects: ProjectsPage;
  day: DayPage;
  week: WeekPage;
  exporter: ExportPage;
}

export const test = base.extend<Fixtures>({
  user: async ({}, use) => use(newUser()),
  auth: async ({ page }, use) => use(new AuthPage(page)),
  shell: async ({ page }, use) => use(new ShellPage(page)),
  dock: async ({ page }, use) => use(new TimerDock(page)),
  projects: async ({ page }, use) => use(new ProjectsPage(page)),
  day: async ({ page }, use) => use(new DayPage(page)),
  week: async ({ page }, use) => use(new WeekPage(page)),
  exporter: async ({ page }, use) => use(new ExportPage(page)),
});

export { expect } from '@playwright/test';
