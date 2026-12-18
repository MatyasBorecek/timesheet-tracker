import { AuthPage } from '../pages/auth.page';
import { newUser } from '../support/data';
import { expect, test } from '../support/fixtures';

test.describe('authentication', () => {
  test('register lands in the app and shows the account', async ({ page, auth, shell, user }) => {
    await auth.register(user);
    await expect(page).toHaveURL(/\/day\//);
    await shell.expectSignedIn(user.name);
  });

  test('sign out, then log in again with the same credentials', async ({ page, auth, shell, user }) => {
    await auth.register(user);
    await shell.signOut();
    await expect(page).toHaveURL(/\/login/);

    await auth.login(user);
    await shell.expectSignedIn(user.name);
  });

  test('a wrong password is rejected and keeps the user on the login page', async ({ page, auth, shell, user }) => {
    await auth.register(user);
    await shell.signOut();

    await auth.gotoLogin();
    await auth.submitLogin(user.email, 'definitely-not-the-password');
    await expect(auth.error).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
    await expect(shell.signOutButton).toBeHidden();
  });

  test('registering an email twice is rejected', async ({ browser, auth, user }) => {
    await auth.register(user);

    const second = await browser.newContext();
    try {
      const page = await second.newPage();
      const secondAuth = new AuthPage(page);
      await secondAuth.gotoRegister();
      await secondAuth.submitRegister({ ...newUser('dup'), email: user.email });
      await expect(secondAuth.duplicateEmailError).toBeVisible();
      await expect(page).toHaveURL(/\/register/);
    } finally {
      await second.close();
    }
  });

  test('the session survives a reload (refresh cookie)', async ({ page, auth, shell, user }) => {
    await auth.register(user);
    await page.reload();
    await shell.expectSignedIn(user.name);
    await expect(page).toHaveURL(/\/day\//);
  });

  test('an unauthenticated visit to a protected page redirects to login', async ({ page }) => {
    await page.goto('/projects');
    await expect(page).toHaveURL(/\/login/);
  });

  test('after signing out the session does not come back on reload', async ({ page, auth, shell, user }) => {
    await auth.register(user);
    await shell.signOut();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Sign in to Stint' })).toBeVisible();
  });
});
