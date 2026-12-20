import { test, expect } from '../src/fixtures';
import { LoginPage } from '../src/pages/login';

// The deployed frontend serves the app and its login screen renders. Needs no credentials.
test.describe('Frontend health', () => {
  test('login screen renders', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { name: 'Vikas Milk Dairy' })).toBeVisible();
    await expect(page.getByText('Sign in to your account')).toBeVisible();
    const login = new LoginPage(page);
    await expect(login.username).toBeVisible();
    await expect(login.password).toHaveAttribute('type', 'password');
  });

  test('a signed-out visitor is sent to the login page from any screen', async ({ page }) => {
    for (const path of ['/inventory', '/customers', '/settings', '/audit-logs']) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login$/);
    }
  });
});
