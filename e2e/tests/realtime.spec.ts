import { AuthPage } from '../pages/auth.page';
import { ShellPage } from '../pages/shell.page';
import { DayPage } from '../pages/day.page';
import { TimerDock } from '../pages/timer-dock.page';
import { newProjectName } from '../support/data';
import { expect, test } from '../support/fixtures';
import { ProjectsPage } from '../pages/projects.page';

test('a timer started in one tab shows up in another and stops there too', async ({ browser, user }) => {
  const project = newProjectName('Realtime');
  const contextA = await browser.newContext();
  const contextB = await browser.newContext();
  try {
    const pageA = await contextA.newPage();
    const authA = new AuthPage(pageA);
    await authA.register(user);
    await pageA.goto('/projects');
    await new ProjectsPage(pageA).create(project);

    // Tab B: a separate browser context, signed in as the same user.
    const pageB = await contextB.newPage();
    await new AuthPage(pageB).login(user);
    await new ShellPage(pageA).expectLive();
    await new ShellPage(pageB).expectLive();
    const dockA = new TimerDock(pageA);
    const dockB = new TimerDock(pageB);
    await dockB.expectIdle();

    await dockA.start(project, 'from tab A');
    await dockB.expectRunning(project); // arrives over the WebSocket, no reload

    await dockB.stop();
    await dockA.expectIdle();
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test('an entry painted in one tab appears in another', async ({ browser, user }) => {
  const project = newProjectName('Live');
  const contextA = await browser.newContext();
  const contextB = await browser.newContext();
  try {
    const pageA = await contextA.newPage();
    await new AuthPage(pageA).register(user);
    await pageA.goto('/projects');
    await new ProjectsPage(pageA).create(project);

    const pageB = await contextB.newPage();
    await new AuthPage(pageB).login(user);

    const dayA = new DayPage(pageA);
    const dayB = new DayPage(pageB);
    await dayB.goto('2025-03-10');
    await dayA.goto('2025-03-10');
    await new ShellPage(pageA).expectLive();
    await new ShellPage(pageB).expectLive();
    await dayA.choosePaintProject(project);
    await dayA.paintWithKeyboard(4);

    await expect(dayB.entryByTime('08:00–09:00')).toBeVisible();
    await dayB.expectTotal('1:00 h');
  } finally {
    await contextA.close();
    await contextB.close();
  }
});
