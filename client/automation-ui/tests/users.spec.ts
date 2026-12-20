import { test, expect } from '../src/fixtures';
import { Api } from '../src/api';
import { Common, field, modal, row } from '../src/pages/common';

test.describe('User management', () => {
  test('an admin creates a salesperson on a shift; after a reload the row shows role, shift, mobile and Active', async ({ adminPage, adminApi, make }) => {
    const page = adminPage;
    const common = new Common(page);
    const username = make.name('user');
    make.forgetUser(username);
    const shifts = ((await adminApi.must('GET', '/api/shifts')) as any[]).sort((a, b) => a.display_order - b.display_order);
    const midday = shifts[1];

    await page.goto('/users');
    await page.getByRole('button', { name: 'Add User' }).click();
    const form = modal(page, 'Add New User');
    await field(form, 'Username').fill(username);
    await field(form, 'Mobile Number').fill('9876501234');
    await field(form, 'Password').fill('Short1');
    await expect(field(form, 'Password')).toHaveAttribute('minlength', '8');
    await field(form, 'Password').fill('E2e-Password-1');
    await field(form, 'Role').selectOption('salesperson');
    await field(form, 'Shift Assignment').selectOption({ label: `${midday.name} (${midday.login_time})` });
    await form.getByRole('button', { name: 'Create User' }).click();
    await common.expectSuccess('User created successfully');

    await page.reload();
    await page.getByPlaceholder('Search by username or mobile...').fill(username);
    const userRow = row(page, username);
    await expect(userRow).toContainText('Salesperson');
    await expect(userRow).toContainText(`${midday.name} (${midday.login_time})`);
    await expect(userRow).toContainText('9876501234');
    await expect(userRow).toContainText('Active');
    // Searching by mobile finds the same person.
    await page.getByPlaceholder('Search by username or mobile...').fill('9876501234');
    await expect(row(page, username)).toBeVisible();
  });

  test('editing a user moves their shift and deactivates the account', async ({ adminPage, adminApi, make }) => {
    const username = make.name('user');
    make.forgetUser(username);
    const shifts = ((await adminApi.must('GET', '/api/shifts')) as any[]).sort((a, b) => a.display_order - b.display_order);
    await adminApi.must('POST', '/api/auth/register', { username, password: 'E2e-Password-1', role: 'salesperson', shift_id: shifts[0].id });
    const evening = shifts[shifts.length - 1];

    const page = adminPage;
    await page.goto('/users');
    await page.getByPlaceholder('Search by username or mobile...').fill(username);
    await row(page, username).getByRole('button', { name: 'Edit User' }).click();
    const form = modal(page, 'Edit User');
    await expect(field(form, 'Username')).toHaveValue(username);
    await expect(form.getByText('Password', { exact: true })).toHaveCount(0); // passwords change through Reset Password only
    await field(form, 'Shift Assignment').selectOption({ label: `${evening.name} (${evening.login_time})` });
    await form.getByLabel('Active Account').uncheck();
    await form.getByRole('button', { name: 'Update User' }).click();
    await new Common(page).expectSuccess('User updated successfully');

    await page.reload();
    await page.getByPlaceholder('Search by username or mobile...').fill(username);
    await expect(row(page, username)).toContainText(`${evening.name} (${evening.login_time})`);
    await expect(row(page, username)).toContainText('Inactive');
  });

  test('a password reset by the admin lets the user sign in with the new password', async ({ adminPage, adminApi, make }) => {
    const username = make.name('user');
    make.forgetUser(username);
    await adminApi.must('POST', '/api/auth/register', { username, password: 'E2e-Password-1', role: 'salesperson' });
    await adminPage.goto('/users');
    await adminPage.getByPlaceholder('Search by username or mobile...').fill(username);
    await row(adminPage, username).getByRole('button', { name: 'Reset Password' }).click();
    const form = modal(adminPage, 'Reset Password');
    await form.getByPlaceholder('Enter new password').fill('E2e-Changed-Pw-2');
    await form.getByRole('button', { name: 'Reset Password' }).click();
    await new Common(adminPage).expectSuccess('Password reset successfully');
    // One sign-in (of the 20 an hour) proves the new password is the one stored.
    const login = await Api.login(username, 'E2e-Changed-Pw-2');
    expect(login.status).toBe(200);
  });

  test('a user without history is deleted after confirming; cancelling first keeps them', async ({ adminPage, adminApi, make }) => {
    const username = make.name('user');
    make.forgetUser(username);
    await adminApi.must('POST', '/api/auth/register', { username, password: 'E2e-Password-1', role: 'salesperson' });
    const page = adminPage;
    const common = new Common(page);
    await page.goto('/users');
    await page.getByPlaceholder('Search by username or mobile...').fill(username);
    await row(page, username).getByRole('button', { name: 'Delete User' }).click();
    await common.cancel('Delete User');
    await expect(row(page, username)).toBeVisible();
    await row(page, username).getByRole('button', { name: 'Delete User' }).click();
    await common.confirm('Delete User', 'Delete');
    await common.expectSuccess('User deleted successfully');
    await page.reload();
    await page.getByPlaceholder('Search by username or mobile...').fill(username);
    await expect(row(page, username)).toHaveCount(0);
  });

  test('deleting a salesperson who has recorded entries is refused with the reason', async ({ adminPage, salesApi, make, run }) => {
    const customer = await make.customer();
    await salesApi.must('POST', `/api/sales-credit/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 10 });
    const username = run.sales!.username;
    await adminPage.goto('/users');
    await adminPage.getByPlaceholder('Search by username or mobile...').fill(username);
    await row(adminPage, username).getByRole('button', { name: 'Delete User' }).click();
    await new Common(adminPage).confirm('Delete User', 'Delete');
    await new Common(adminPage).expectError(`Cannot delete user '${username}' because they have associated records`);
    await adminPage.reload();
    await adminPage.getByPlaceholder('Search by username or mobile...').fill(username);
    await expect(row(adminPage, username)).toBeVisible();
  });

  test('a regular admin can create salespeople only', async ({ adminPage, run }) => {
    test.skip(Boolean(run.admin!.user.isSuperAdmin), 'the configured admin is a super admin');
    await adminPage.goto('/users');
    await adminPage.getByRole('button', { name: 'Add User' }).click();
    const form = modal(adminPage, 'Add New User');
    await expect(field(form, 'Role').locator('option')).toHaveText(['Salesperson']);
    await expect(form.getByText('You can only create salesperson users. Only super admins can create admin users.')).toBeVisible();
  });

  test('a super admin creates an admin (no shift asked) who is shown with the Admin badge and MFA Off', async ({ superPage, make }) => {
    const username = make.name('adm');
    make.forgetUser(username);
    await superPage.goto('/users');
    await superPage.getByRole('button', { name: 'Add User' }).click();
    const form = modal(superPage, 'Add New User');
    await expect(field(form, 'Role').locator('option')).toHaveText(['Salesperson', 'Admin', 'Super Admin']);
    await field(form, 'Username').fill(username);
    await field(form, 'Password').fill('E2e-Password-1');
    await field(form, 'Role').selectOption('admin');
    await expect(form.getByText('Shift Assignment')).toHaveCount(0);
    await form.getByRole('button', { name: 'Create User' }).click();
    await new Common(superPage).expectSuccess('User created successfully');
    await superPage.reload();
    await superPage.getByPlaceholder('Search by username or mobile...').fill(username);
    const adminRow = row(superPage, username);
    await expect(adminRow.getByRole('cell').nth(2)).toHaveText('Admin');
    await expect(adminRow.getByRole('cell').nth(5)).toHaveText('Off');
    await expect(adminRow.getByRole('button', { name: `Require MFA for ${username}` })).toBeVisible();
  });
});
