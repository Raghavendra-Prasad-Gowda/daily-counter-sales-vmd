import { test, expect } from '../src/fixtures';
import { LoginPage } from '../src/pages/login';
import { Common } from '../src/pages/common';

// Real sign-ins through the form. Login is limited to 20/hour/IP (shared with the API suite), so this file holds the
// only form sign-ins of the run: one success and one wrong password.
test.describe('Sign in and out', () => {
  test('an unknown address ends up on the login page, not a blank screen', async ({ page }) => {
    await page.goto('/no-such-page');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('a salesperson signs in with the form, lands on the dashboard, and the session survives a reload', async ({ page, run }) => {
    test.skip(!run.sales, 'E2E admin credentials are not configured');
    const login = new LoginPage(page);
    await login.open();
    await login.signIn(run.sales!.username, run.sales!.password);
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('button', { name: new RegExp(run.sales!.username) })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button', { name: new RegExp(run.sales!.username) })).toBeVisible();

    // Logging out (from the user menu) asks first; cancelling keeps the session.
    const common = new Common(page);
    const userMenu = page.getByRole('button', { name: new RegExp(run.sales!.username) });
    await userMenu.click();
    await page.getByRole('button', { name: 'Logout' }).click();
    await common.cancel('Confirm Logout');
    await expect(page).toHaveURL(/\/$/);
    await expect(userMenu).toBeVisible();
    await userMenu.click();
    await page.getByRole('button', { name: 'Logout' }).click();
    await common.confirm('Confirm Logout', 'Logout');
    await expect(page).toHaveURL(/\/login$/);
    // Signed out for real: a protected screen goes back to the login page.
    await page.goto('/inventory');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('a wrong password is refused: the message shows, the username stays and the password is cleared', async ({ page, run }) => {
    test.skip(!run.sales, 'E2E admin credentials are not configured');
    const login = new LoginPage(page);
    await login.open();
    await login.signIn(run.sales!.username, 'definitely-not-the-password');
    await expect(page.getByText('Invalid username or password')).toBeVisible();
    await expect(login.username).toHaveValue(run.sales!.username);
    await expect(login.password).toHaveValue('');
    await expect(page).toHaveURL(/\/login$/);
    // Typing again clears the message.
    await login.password.fill('x');
    await expect(page.getByText('Invalid username or password')).toBeHidden();
  });

  test('the user menu shows who is signed in and links to Settings', async ({ adminPage, run }) => {
    await adminPage.goto('/');
    await adminPage.getByRole('button', { name: new RegExp(run.admin!.user.username) }).click();
    await adminPage.getByRole('link', { name: 'Settings' }).last().click();
    await expect(adminPage).toHaveURL(/\/settings$/);
  });
});

const ADMIN_LINKS = [
  'Dashboard', 'Daily Sales Counter', 'Aggregated Sales', 'Aggregated Credit', 'Sales Breakdown', 'Products',
  'Categories', 'Rate Sheet', 'Reports', 'Customer Credit', 'Users', 'Settings',
];

test.describe('Navigation and access per role', () => {
  test('an admin sees every admin page; Audit Logs only for a super admin', async ({ adminPage, run }) => {
    await adminPage.goto('/');
    const nav = new Common(adminPage).nav();
    for (const name of ADMIN_LINKS) await expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Customer Credit' })).toHaveAttribute('href', '/customers');
    await expect(nav.getByRole('link', { name: 'Audit Logs' })).toHaveCount(run.admin!.user.isSuperAdmin ? 1 : 0);
  });

  test('a regular admin is bounced from the audit log and the salesperson credit page', async ({ adminPage, run }) => {
    test.skip(Boolean(run.admin!.user.isSuperAdmin), 'the configured admin is a super admin');
    for (const path of ['/audit-logs', '/sales-credit']) {
      await adminPage.goto(path);
      await expect(adminPage).toHaveURL(/\/$/);
    }
  });

  test('a super admin opens the audit log', async ({ superPage }) => {
    await superPage.goto('/');
    await new Common(superPage).nav().getByRole('link', { name: 'Audit Logs' }).click();
    await expect(superPage).toHaveURL(/\/audit-logs$/);
  });

  test('a salesperson sees only Dashboard, Daily Sales Counter, Customer Credit, My Credit Report and Settings', async ({ salesPage }) => {
    await salesPage.goto('/');
    const nav = new Common(salesPage).nav();
    await expect(nav.getByRole('link')).toHaveText(['Dashboard', 'Daily Sales Counter', 'Customer Credit', 'My Credit Report', 'Settings']);
    await expect(nav.getByRole('link', { name: 'Customer Credit' })).toHaveAttribute('href', '/sales-credit');
  });

  test('a salesperson typing an admin address is sent back to the dashboard', async ({ salesPage }) => {
    for (const path of ['/aggregated', '/breakdown', '/products', '/categories', '/rates', '/users', '/reports', '/customers', '/customers/daily-summary', '/audit-logs']) {
      await salesPage.goto(path);
      await expect(salesPage, path).toHaveURL(/\/$/);
    }
  });

  test('the current page is marked in the sidebar and named in the top bar', async ({ adminPage }) => {
    await adminPage.goto('/products');
    const link = new Common(adminPage).nav().getByRole('link', { name: 'Products' });
    await expect(link).toHaveAttribute('aria-current', 'page');
    await expect(adminPage.getByRole('heading', { level: 2, name: 'Products' }).first()).toBeVisible();
  });
});
