import { test, expect } from '../src/fixtures';
import { Common, field } from '../src/pages/common';
import { Api } from '../src/api';
import { signedInPage } from '../src/browser';
import { removeSalesperson } from '../global-teardown';

test.describe('Settings', () => {
  test('a salesperson sees their profile, cannot change the username, and updates their mobile number', async ({ salesPage, run }) => {
    const page = salesPage;
    await page.goto('/settings');
    await expect(page.getByText('As a salesperson, you can update your mobile number and password.')).toBeVisible();
    await expect(page.getByRole('main').getByText(run.sales!.username, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Edit Profile' }).click();
    await expect(field(page, 'Username')).toBeDisabled();
    const mobile = `98${String(Date.now()).slice(-8)}`;
    await field(page, 'Mobile Number').fill(mobile);
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await new Common(page).expectSuccess('Profile updated successfully!');
    await page.reload();
    await expect(page.getByText(mobile)).toBeVisible();
  });

  test('cancelling a profile edit keeps the saved values', async ({ adminPage, run }) => {
    await adminPage.goto('/settings');
    await adminPage.getByRole('button', { name: 'Edit Profile' }).click();
    await field(adminPage, 'Username').fill('E2E-should-not-be-saved');
    await adminPage.getByRole('button', { name: 'Cancel' }).click();
    await expect(adminPage.getByRole('main').getByText(run.admin!.user.username, { exact: true })).toBeVisible();
    await adminPage.reload();
    await expect(adminPage.getByRole('main').getByText(run.admin!.user.username, { exact: true })).toBeVisible();
  });

  test('a password change is checked: a mismatch never reaches the server; a wrong current password is refused', async ({ salesPage }) => {
    const page = salesPage;
    const common = new Common(page);
    await page.goto('/settings');
    await page.getByRole('button', { name: 'Password' }).click();
    await expect(page.getByText('Minimum 8 characters')).toBeVisible();
    await expect(field(page, 'New Password')).toHaveAttribute('minlength', '8');

    await field(page, 'Current Password').fill('anything-1');
    await field(page, 'New Password').fill('E2e-New-Pw-1');
    await field(page, 'Confirm New Password').fill('E2e-New-Pw-2');
    await page.getByRole('button', { name: 'Change Password' }).click();
    await common.expectError('New passwords do not match');

    await field(page, 'Confirm New Password').fill('E2e-New-Pw-1');
    await page.getByRole('button', { name: 'Change Password' }).click();
    await common.expectError('Current password is incorrect');
    // What was typed stays so it can be corrected.
    await expect(field(page, 'New Password')).toHaveValue('E2e-New-Pw-1');
  });

  // A password change ends the account's sessions, so this uses its own salesperson, never the run's shared one.
  test('a salesperson changes their password, stays signed in, and their other session ends', async ({ browser, adminApi, make, run, onCleanup }) => {
    const username = make.name('pwd');
    const password = `E2e-${run.runId}-Pw1`;
    const shiftId = ((await adminApi.must('GET', '/api/shifts')) as any[])[0].id;
    await adminApi.must('POST', '/api/auth/register', { username, password, role: 'salesperson', shift_id: shiftId });
    const id = ((await adminApi.must('GET', '/api/users')) as any[]).find((u) => u.username === username).id;
    onCleanup(() => removeSalesperson(run.admin!.token, id));
    const login = await Api.login(username, password);
    expect(login.status).toBe(200);
    const { accessToken, ...user } = login.body;
    const other = await Api.create(accessToken);
    const { context, page } = await signedInPage(browser, { token: accessToken, user });
    onCleanup(async () => {
      await context.close();
      await other.dispose();
    });

    await page.goto('/settings');
    await page.getByRole('button', { name: 'Password' }).click();
    const next = `${password}-2`;
    await field(page, 'Current Password').fill(password);
    await field(page, 'New Password').fill(next);
    await field(page, 'Confirm New Password').fill(next);
    await page.getByRole('button', { name: 'Change Password' }).click();
    await new Common(page).expectSuccess('Password changed successfully!');
    await expect(field(page, 'Current Password')).toHaveValue('');

    expect((await other.get('/api/settings/profile')).status).toBe(401);
    await page.reload();
    await expect(page.getByRole('main').getByText(username, { exact: true })).toBeVisible();
  });

  test('the Counter Layout tab is for admins; Security (MFA) only for super admins', async ({ salesPage, adminPage, superPage, run }) => {
    await salesPage.goto('/settings');
    await expect(salesPage.getByRole('button', { name: 'Counter Layout' })).toHaveCount(0);
    await expect(salesPage.getByRole('button', { name: 'Security' })).toHaveCount(0);
    await adminPage.goto('/settings');
    await expect(adminPage.getByRole('button', { name: 'Counter Layout' })).toBeVisible();
    await expect(adminPage.getByRole('button', { name: 'Security' })).toHaveCount(run.admin!.user.isSuperAdmin ? 1 : 0);
    await superPage.goto('/settings');
    await superPage.getByRole('button', { name: 'Security' }).click();
    await expect(superPage.getByText(/two-factor|authenticator|MFA/i).first()).toBeVisible();
  });
});
