import { test, expect } from '../src/fixtures';
import { Api } from '../src/api';

test.describe('Users', () => {
  test('an admin creates a salesperson who can sign in and sees their shift', async ({ admin, make, run }) => {
    const sp = await make.salesperson();
    const users = await admin.get('/api/users');
    const row = (users.body as any[]).find((u) => u.id === sp.id);
    expect(row).toEqual(expect.objectContaining({ username: sp.username, role: 'salesperson', is_active: true, is_super_admin: false }));
    expect(row.shift_id).toBe(run.salesperson!.shiftId);
    expect(JSON.stringify(row)).not.toMatch(/password|hash/i);

    const login = await Api.login(sp.username, sp.password);
    expect(login.status).toBe(200);
    expect(login.body.role).toBe('salesperson');
  });

  test('a duplicate username is refused', async ({ admin, make, run }) => {
    const sp = await make.salesperson();
    const res = await admin.post('/api/auth/register', { username: sp.username, password: 'Passw0rd-123', role: 'salesperson', shift_id: run.salesperson!.shiftId });
    expect(res.status).toBe(400);
  });

  test('registration validates the body', async ({ admin }) => {
    expect((await admin.post('/api/auth/register', { username: 'E2E-x' })).status).toBe(400);
    expect((await admin.post('/api/auth/register', { username: 'E2E-x', password: 'short', role: 'salesperson', shift_id: 1 })).status).toBe(400);
  });

  test('only a super admin can create an admin', async ({ admin, run }) => {
    test.skip(run.adminIsSuper, 'the configured admin is a super admin');
    const res = await admin.post('/api/auth/register', { username: 'E2E-never-admin', password: 'Passw0rd-123', role: 'admin' });
    expect(res.status).toBe(403);
    expect(res.body.message).toBe('Only super admins can create admin users');
  });

  test('an admin updates a salesperson mobile number', async ({ admin, make }) => {
    const sp = await make.salesperson();
    const res = await admin.put(`/api/users/${sp.id}`, { mobile: '9123456780' });
    expect(res.status).toBe(200);
    const users = await admin.get('/api/users');
    expect((users.body as any[]).find((u) => u.id === sp.id).mobile).toBe('9123456780');
  });

  test('resetting a password lets the user sign in with the new one only', async ({ admin, make }) => {
    const sp = await make.salesperson();
    const reset = await admin.post(`/api/users/${sp.id}/reset-password`, { password: 'Brand-New-Pw-9' });
    expect(reset.status).toBe(200);
    expect((await Api.login(sp.username, 'Brand-New-Pw-9')).status).toBe(200);
    expect((await Api.login(sp.username, sp.password)).status).toBe(401);
  });

  test('a password reset enforces the minimum length', async ({ admin, make }) => {
    const sp = await make.salesperson();
    const res = await admin.post(`/api/users/${sp.id}/reset-password`, { password: 'short' });
    expect(res.status).toBe(400);
  });

  test('a user with no records can be deleted', async ({ admin, make }) => {
    const sp = await make.salesperson();
    const del = await admin.del(`/api/users/${sp.id}`);
    expect(del.status).toBe(200);
    const users = await admin.get('/api/users');
    expect((users.body as any[]).some((u) => u.id === sp.id)).toBe(false);
  });

  test('a user cannot be updated or deleted if the id is unknown or malformed', async ({ admin }) => {
    expect((await admin.del('/api/users/abc')).status).toBe(400);
    const unknown = await admin.put('/api/users/99999999', { mobile: '9123456780' });
    expect(unknown.status).toBe(404);
    expect(unknown.body.message).toBe('User not found');
    expect((await admin.put('/api/users/abc', { mobile: '9123456780' })).status).toBe(400);
  });

  test('the user list never includes the caller', async ({ admin, run }) => {
    const users = await admin.get('/api/users');
    expect(users.status).toBe(200);
    const me = run.adminLogin?.body?.id;
    test.skip(!me, 'the admin sign-in answer is not available');
    expect((users.body as any[]).some((u) => u.id === me)).toBe(false);
    // The run's salesperson is listed, and no secret travels with any user.
    expect((users.body as any[]).some((u) => u.id === run.salesperson?.id)).toBe(true);
    expect(JSON.stringify(users.body)).not.toMatch(/password|mfa_secret|mfa_backup_codes/);
  });

  test('a super admin sees the audit log and can filter it', async ({ superAdmin }) => {
    const res = await superAdmin.get('/api/audit-logs?limit=5');
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeLessThanOrEqual(5);
    expect(res.body.pagination).toMatchObject({ page: 1, limit: 5 });
    const filters = await superAdmin.get('/api/audit-logs/filters');
    expect(filters.status).toBe(200);
    expect(Array.isArray(filters.body.actions)).toBe(true);
    // Filtering by an action returns only that action.
    const action = filters.body.actions[0];
    const only = (await superAdmin.get(`/api/audit-logs?action=${action}&limit=20`)).body.data as any[];
    expect(only.length).toBeGreaterThan(0);
    expect(only.every((r) => r.action === action)).toBe(true);
  });

});

test.describe('Shifts and settings', () => {
  test('there are three shifts in order and exactly one is the last', async ({ sales }) => {
    const res = await sales.get('/api/shifts');
    expect(res.status).toBe(200);
    const shifts = res.body as any[];
    expect(shifts.map((s) => s.display_order)).toEqual([...shifts.map((s) => s.display_order)].sort((a, b) => a - b));
    expect(shifts.filter((s) => s.is_last_shift)).toHaveLength(1);
    expect(shifts[shifts.length - 1].is_last_shift).toBe(true);
    expect(shifts.length).toBeGreaterThanOrEqual(3);
  });

  test('a salesperson cannot change app settings; an admin can read them', async ({ sales, admin }) => {
    const res = await sales.put('/api/settings/app', { e2e_key: 'x' });
    expect(res.status).toBe(403);
    expect((await admin.get('/api/settings/app')).status).toBe(200);
  });

  test('a salesperson cannot rename themselves', async ({ sales }) => {
    const res = await sales.put('/api/settings/profile', { username: 'E2E-renamed-self' });
    expect(res.status).toBe(403);
    expect(res.body.message).toBe('Salespeople cannot change their username. Contact an admin.');
    expect((await sales.get('/api/settings/profile')).body.username).not.toBe('E2E-renamed-self');
  });
});
