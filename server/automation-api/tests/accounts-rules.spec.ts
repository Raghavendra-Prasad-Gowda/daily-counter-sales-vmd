import crypto from 'node:crypto';
import { test, expect } from '../src/fixtures';
import { Api } from '../src/api';
import { readState } from '../src/state';
import { istDate } from '../src/dates';

// Throwaway people for the privilege rules. Created once with the super admin, deactivated afterwards
// (they have signed in, so the API refuses to delete them).
interface Person { id: number; username: string; password: string; api: Api }
let plainAdmin: Person | null = null;
let supersToClean: number[] = [];

async function newUser(sup: Api, role: 'admin' | 'super_admin' | 'salesperson', label: string, login: boolean): Promise<Person> {
  const st = readState();
  const username = `E2E-${label}-${st.runId}-${crypto.randomBytes(2).toString('hex')}`;
  const password = `E2e-${st.runId}-Pw1`;
  const body: Record<string, unknown> = { username, password, role };
  if (role === 'salesperson') body.shift_id = st.salesperson?.shiftId;
  const res = await sup.post('/api/auth/register', body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const id = ((await sup.get('/api/users')).body as any[]).find((u) => u.username === username).id;
  supersToClean.push(id);
  let api = null as unknown as Api;
  if (login) {
    const session = await Api.login(username, password);
    expect(session.status).toBe(200);
    api = await Api.create(session.body.accessToken);
  }
  return { id, username, password, api };
}

test.beforeAll(async () => {
  const st = readState();
  if (!st.superToken) return;
  const sup = await Api.create(st.superToken);
  plainAdmin = await newUser(sup, 'admin', 'adm', true);
  await sup.dispose();
});

test.afterAll(async () => {
  const st = readState();
  if (!st.superToken) return;
  const sup = await Api.create(st.superToken);
  for (const id of supersToClean) {
    // A super admin must be demoted before it can be deactivated by the API's own rules; both are tolerated.
    await sup.put(`/api/users/${id}`, { role: 'admin' });
    const del = await sup.del(`/api/users/${id}`);
    if (del.status !== 200) await sup.put(`/api/users/${id}`, { is_active: false });
  }
  await plainAdmin?.api?.dispose();
  await sup.dispose();
  supersToClean = [];
});

test.describe('Registration and user updates: who may do what', () => {
  test('a super admin creates an admin and a super admin; both show their flags to a super admin only', async ({ superAdmin }) => {
    const adm = await newUser(superAdmin, 'admin', 'newadm', false);
    const sup = await newUser(superAdmin, 'super_admin', 'newsup', false);
    const list = (await superAdmin.get('/api/users')).body as any[];
    expect(list.find((u) => u.id === adm.id)).toMatchObject({ role: 'admin', is_super_admin: false, is_active: true });
    expect(list.find((u) => u.id === sup.id)).toMatchObject({ role: 'admin', is_super_admin: true });
    // A plain admin never sees super admins in the list.
    const seen = ((await plainAdmin!.api.get('/api/users')).body as any[]).map((u) => u.id);
    expect(seen).toContain(adm.id);
    expect(seen).not.toContain(sup.id);
  });

  test('the user list never leaks passwords or secrets', async ({ superAdmin }) => {
    const res = await superAdmin.get('/api/users');
    const text = JSON.stringify(res.body);
    for (const secret of ['password_hash', 'mfa_secret', 'mfa_backup_codes']) expect(text).not.toContain(secret);
  });

  test('a plain admin can create and manage salespersons but nothing above', async ({ superAdmin }) => {
    const admin = plainAdmin!.api;
    const sp = await newUser(admin, 'salesperson', 'sp', false);
    const asAdmin = await admin.post('/api/auth/register', { username: `E2E-x-${Date.now()}`, password: 'Abcd1234', role: 'admin' });
    expect(asAdmin.status).toBe(403);
    expect(asAdmin.body.message).toBe('Only super admins can create admin users');
    const asSuper = await admin.post('/api/auth/register', { username: `E2E-y-${Date.now()}`, password: 'Abcd1234', role: 'super_admin' });
    expect(asSuper.status).toBe(403);
    const noRole = await admin.post('/api/auth/register', { username: `E2E-z-${Date.now()}`, password: 'Abcd1234' });
    expect(noRole.status).toBe(403);
    expect(noRole.body.message).toBe('You can only create salesperson users');

    expect((await admin.put(`/api/users/${sp.id}`, { mobile: '9000000001' })).status).toBe(200);
    const promote = await admin.put(`/api/users/${sp.id}`, { role: 'admin' });
    expect(promote.status).toBe(403);
    expect(promote.body.message).toBe('Only super admins can promote users to admin role');
    expect((await admin.put(`/api/users/${sp.id}`, { role: 'super_admin' })).status).toBe(403);
    expect((await admin.put(`/api/users/${sp.id}`, { role: 'salesperson' })).status).toBe(200);
    void superAdmin;
  });

  test('a plain admin cannot edit, reset or delete another admin', async ({ superAdmin }) => {
    const target = await newUser(superAdmin, 'admin', 'peer', false);
    const admin = plainAdmin!.api;
    expect((await admin.put(`/api/users/${target.id}`, { is_active: false })).status).toBe(403);
    expect((await admin.put(`/api/users/${target.id}`, { role: 'salesperson' })).status).toBe(403);
    expect((await admin.post(`/api/users/${target.id}/reset-password`, { password: 'Passw0rd-999' })).status).toBe(403);
    expect((await admin.del(`/api/users/${target.id}`)).status).toBe(403);
    const list = (await superAdmin.get('/api/users')).body as any[];
    expect(list.find((u) => u.id === target.id)).toMatchObject({ role: 'admin', is_active: true });
  });

  test('a plain admin cannot edit, reset or see a super admin', async ({ superAdmin }) => {
    const target = await newUser(superAdmin, 'super_admin', 'tgt', false);
    const admin = plainAdmin!.api;
    const edit = await admin.put(`/api/users/${target.id}`, { mobile: '9000000002' });
    expect(edit.status).toBe(403);
    expect(edit.body.message).toBe('You do not have permission to edit this user');
    const reset = await admin.post(`/api/users/${target.id}/reset-password`, { password: 'Newpass123' });
    expect(reset.status).toBe(403);
    expect(reset.body.message).toBe("You do not have permission to reset this user's password");
    expect(((await admin.get('/api/users')).body as any[]).some((u) => u.id === target.id)).toBe(false);
  });

  test('a super admin cannot be deleted or deactivated until changed to admin', async ({ superAdmin }) => {
    const target = await newUser(superAdmin, 'super_admin', 'nodel', false);
    const del = await superAdmin.del(`/api/users/${target.id}`);
    expect(del.status).toBe(403);
    expect(del.body.message).toBe('Cannot delete super admin users. Change them to Admin first.');
    const off = await superAdmin.put(`/api/users/${target.id}`, { is_active: false });
    expect(off.status).toBe(400);
    expect(off.body.message).toBe('A super admin cannot be deactivated. Change them to Admin first.');
    expect((await superAdmin.put(`/api/users/${target.id}`, { role: 'admin' })).status).toBe(200);
    expect((await superAdmin.put(`/api/users/${target.id}`, { is_active: false })).status).toBe(200);
  });

  test('a super admin promotes a salesperson to admin and back', async ({ superAdmin }) => {
    const sp = await newUser(superAdmin, 'salesperson', 'promo', false);
    const up = await superAdmin.put(`/api/users/${sp.id}`, { role: 'admin' });
    expect(up.status).toBe(200);
    expect(up.body.user).toMatchObject({ role: 'admin', is_super_admin: false });
    const down = await superAdmin.put(`/api/users/${sp.id}`, { role: 'salesperson' });
    expect(down.body.user.role).toBe('salesperson');
    const both = await superAdmin.put(`/api/users/${sp.id}`, { role: 'super_admin' });
    expect(both.body.user).toMatchObject({ role: 'admin', is_super_admin: true });
  });

  test('a super admin can only be changed to admin; you cannot demote yourself', async ({ superAdmin }) => {
    const target = await newUser(superAdmin, 'super_admin', 'dem', false);
    const direct = await superAdmin.put(`/api/users/${target.id}`, { role: 'salesperson' });
    expect(direct.status).toBe(400);
    expect(direct.body.message).toBe('A super admin can only be changed to Admin. Change them to Admin first, then to Salesperson.');

    const me = (await superAdmin.get('/api/settings/profile')).body;
    const self = await superAdmin.put(`/api/users/${me.id}`, { role: 'admin' });
    expect(self.status).toBe(400);
    expect(self.body.message).toBe('You cannot demote yourself. Ask another super admin to do it.');
    expect((await superAdmin.get('/api/settings/profile')).body.is_super_admin).toBe(true);
  });

  test('another super admin cannot demote the root super admin', async ({ superAdmin }) => {
    const rootName = process.env.E2E_ROOT_SUPERADMIN_USERNAME;
    test.skip(!rootName, "set E2E_ROOT_SUPERADMIN_USERNAME to the target environment's ROOT_SUPER_ADMIN_USERNAME");
    const root = ((await superAdmin.get('/api/users')).body as any[]).find((u) => u.username === rootName);
    test.skip(!root, 'the root super admin is not visible to this account');

    // A throwaway super admin plays "another super admin", so this also works when the configured account is the root.
    const other = await newUser(superAdmin, 'super_admin', 'root', true);
    const res = await other.api.put(`/api/users/${root.id}`, { role: 'admin' });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('The root super admin account cannot be demoted.');
    const after = ((await superAdmin.get('/api/users')).body as any[]).find((u) => u.id === root.id);
    expect(after.is_super_admin).toBe(true);
    await other.api.dispose();
  });

  test('a demoted super admin loses the rights at once, with the token they already hold', async ({ superAdmin }) => {
    const target = await newUser(superAdmin, 'super_admin', 'drop', true);
    expect((await target.api.get('/api/audit-logs/filters')).status).toBe(200);
    expect((await target.api.get('/api/audit-logs')).status).toBe(200);

    const demote = await superAdmin.put(`/api/users/${target.id}`, { role: 'admin' });
    expect(demote.status).toBe(200);
    expect(demote.body.user).toMatchObject({ role: 'admin', is_super_admin: false });
    expect((await target.api.get('/api/audit-logs/filters')).status).toBe(403);
    expect((await target.api.get('/api/audit-logs')).status).toBe(403);
    // Still an admin, so ordinary admin work continues.
    expect((await target.api.get('/api/users')).status).toBe(200);
    await target.api.dispose();
  });

  test('a username already taken, empty, or too long is refused; a salesperson can be moved between shifts', async ({ superAdmin, run }) => {
    const a = await newUser(superAdmin, 'salesperson', 'dupa', false);
    const b = await newUser(superAdmin, 'salesperson', 'dupb', false);
    const clash = await superAdmin.put(`/api/users/${b.id}`, { username: a.username });
    expect(clash.status).toBe(400);
    expect(clash.body.message).toBe('Username already exists');
    expect((await superAdmin.put(`/api/users/${b.id}`, { username: '' })).status).toBe(400);
    expect((await superAdmin.put(`/api/users/${b.id}`, { username: 'u'.repeat(101) })).status).toBe(400);
    expect((await superAdmin.put(`/api/users/${b.id}`, { mobile: '1'.repeat(21) })).status).toBe(400);

    const shifts = (await superAdmin.get('/api/shifts')).body as any[];
    const other = shifts.find((s) => s.id !== run.salesperson!.shiftId);
    const moved = await superAdmin.put(`/api/users/${b.id}`, { shift_id: other.id });
    expect(moved.body.user.shift.id).toBe(other.id);
    const cleared = await superAdmin.put(`/api/users/${b.id}`, { shift_id: null });
    expect(cleared.body.user.shift_id).toBeNull();
  });

  test('registration validates username, password length, mobile length and a taken username', async ({ superAdmin }) => {
    const taken = await superAdmin.post('/api/auth/register', { username: plainAdmin!.username, password: 'Abcd1234', role: 'salesperson' });
    expect(taken.status).toBe(400);
    expect(taken.body.message).toBe('Username already exists');
    expect((await superAdmin.post('/api/auth/register', { username: 'u'.repeat(101), password: 'Abcd1234' })).status).toBe(400);
    expect((await superAdmin.post('/api/auth/register', { username: 'E2E-short', password: 'short' })).status).toBe(400);
    expect((await superAdmin.post('/api/auth/register', { username: 'E2E-mob', password: 'Abcd1234', mobile: '1'.repeat(21) })).status).toBe(400);
    expect((await superAdmin.post('/api/auth/register', { username: 'E2E-role', password: 'Abcd1234', role: 'owner' })).status).toBe(400);
  });

  test('a user who has records is refused deletion with advice to deactivate; reset of an unknown user is 404', async ({ admin, run }) => {
    const del = await admin.del(`/api/users/${run.salesperson!.id}`);
    expect(del.status).toBe(400);
    expect(del.body.message).toMatch(/because they have associated records\. Please deactivate the account instead\.$/);
    expect((await admin.post('/api/users/99999999/reset-password', { password: 'Newpass123' })).status).toBe(404);
  });

  test('deactivating and reactivating changes who can sign in', async ({ superAdmin }) => {
    const sp = await newUser(superAdmin, 'salesperson', 'toggle', false);
    expect((await superAdmin.put(`/api/users/${sp.id}`, { is_active: false })).body.user.is_active).toBe(false);
    // Signing in as an inactive account is covered in auth.spec.ts (it costs one of the 20 logins per hour).
    expect((await superAdmin.put(`/api/users/${sp.id}`, { is_active: true })).body.user.is_active).toBe(true);
  });
});

test.describe('Own profile, password and app settings', () => {
  test('the profile never shows the password hash', async ({ sales }) => {
    const res = await sales.get('/api/settings/profile');
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain('password');
    expect(res.body).toEqual(expect.objectContaining({ id: expect.any(Number), username: expect.any(String), role: 'salesperson' }));
  });

  test('a salesperson may change their mobile number but not their username', async ({ sales }) => {
    const mobile = await sales.put('/api/settings/profile', { mobile: '9000000003' });
    expect(mobile.status).toBe(200);
    expect(mobile.body.mobile).toBe('9000000003');
    const rename = await sales.put('/api/settings/profile', { username: 'E2E-new-name' });
    expect(rename.status).toBe(403);
    expect(rename.body.message).toBe('Salespeople cannot change their username. Contact an admin.');
    expect((await sales.put('/api/settings/profile', { mobile: '1'.repeat(21) })).status).toBe(400);
  });

  test('an admin renames themselves; a taken username is refused', async ({ superAdmin }) => {
    const me = plainAdmin!;
    const other = await newUser(superAdmin, 'salesperson', 'taken', false);
    const clash = await me.api.put('/api/settings/profile', { username: other.username });
    expect(clash.status).toBe(400);
    expect(clash.body.message).toBe('Username already exists');
    const renamed = `${me.username}-r`;
    const ok = await me.api.put('/api/settings/profile', { username: renamed });
    expect(ok.status).toBe(200);
    expect(ok.body.username).toBe(renamed);
    me.username = renamed;
  });

  test('changing the password needs the right current one, and the new one then becomes the current one', async ({ superAdmin }) => {
    void superAdmin;
    const me = plainAdmin!;
    const wrong = await me.api.post('/api/settings/change-password', { currentPassword: 'not-it-at-all', newPassword: 'Another1234' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.message).toBe('Current password is incorrect');
    const changed = await me.api.post('/api/settings/change-password', { currentPassword: me.password, newPassword: 'Another1234' });
    expect(changed.status).toBe(200);
    expect(changed.body.message).toBe('Password changed successfully');
    // Every earlier session ends; the caller carries on with the token in the answer. The old token needs a client
    // of its own: me.api has also been handed the new cookie.
    const other = await Api.create(me.api.token);
    expect((await other.get('/api/settings/profile')).status).toBe(401);
    await other.dispose();
    await me.api.dispose();
    me.api = await Api.create(changed.body.accessToken);
    expect((await me.api.get('/api/settings/profile')).status).toBe(200);
    // The old one no longer proves anything; the new one does.
    expect((await me.api.post('/api/settings/change-password', { currentPassword: me.password, newPassword: 'Third12345' })).status).toBe(400);
    const again = await me.api.post('/api/settings/change-password', { currentPassword: 'Another1234', newPassword: 'Third12345' });
    expect(again.status).toBe(200);
    await me.api.dispose();
    me.api = await Api.create(again.body.accessToken);
    me.password = 'Third12345';
  });

  test('app settings round-trip strings, numbers, booleans and objects; a salesperson can read them', async ({ admin, sales, run }) => {
    const key = `e2e_${run.runId}`;
    const put = await admin.put('/api/settings/app', { [`${key}_s`]: 'hello', [`${key}_n`]: 42, [`${key}_b`]: true, [`${key}_o`]: { a: [1, 2] } });
    expect(put.status).toBe(200);
    expect(put.body.message).toBe('Settings updated successfully');
    const read = (await sales.get('/api/settings/app')).body;
    expect(read).toMatchObject({ [`${key}_s`]: 'hello', [`${key}_n`]: 42, [`${key}_b`]: true, [`${key}_o`]: { a: [1, 2] } });
    expect((await admin.put('/api/settings/app', 'nope' as any)).status).toBe(400);
  });
});

test.describe('Audit log', () => {
  test('only a super admin can read it', async ({ superAdmin, admin, sales, run }) => {
    expect((await superAdmin.get('/api/audit-logs')).status).toBe(200);
    expect((await sales.get('/api/audit-logs')).status).toBe(403);
    expect((await sales.get('/api/audit-logs/filters')).status).toBe(403);
    if (!run.adminIsSuper) expect((await admin.get('/api/audit-logs')).status).toBe(403);
    expect((await plainAdmin!.api.get('/api/audit-logs')).status).toBe(403);
  });

  test('creating a customer leaves a row with who, what and which record', async ({ superAdmin, make }) => {
    const customer = await make.customer();
    const rows = (await superAdmin.get(`/api/audit-logs?action=CUSTOMER_CREATED&tableName=customers&limit=100`)).body.data as any[];
    const row = rows.find((r) => r.record_id === customer.id);
    expect(row).toBeTruthy();
    expect(row.user.username).toBeTruthy();
    expect(row.new_values).toMatchObject({ name: customer.name, mobile: customer.mobile });
    expect(row.timestamp).toBeTruthy();
  });

  test('editing and deleting a ledger entry keep the old values', async ({ superAdmin, admin, make }) => {
    const customer = await make.customer();
    const entry = await admin.post(`/api/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 100, note: 'before' });
    await admin.put(`/api/customers/${customer.id}/entries/${entry.body.id}`, { amount: 120, note: 'after' });
    await admin.del(`/api/customers/${customer.id}/entries/${entry.body.id}`);
    const find = async (action: string) =>
      ((await superAdmin.get(`/api/audit-logs?action=${action}&limit=100`)).body.data as any[]).find((r) => r.record_id === entry.body.id);
    const upd = await find('LEDGER_ENTRY_UPDATED');
    expect(upd.old_values).toMatchObject({ customer_id: customer.id, type: 'CREDIT_GIVEN', amount: 100, note: 'before' });
    expect(upd.new_values).toMatchObject({ amount: 120, note: 'after' });
    const del = await find('LEDGER_ENTRY_DELETED');
    expect(del.old_values).toMatchObject({ customer_id: customer.id, amount: 120, note: 'after' });
  });

  test('rate and user changes are audited', async ({ superAdmin, admin, make }) => {
    const product = await make.product();
    const rate = await admin.post('/api/rates', { product_id: product.id, purchase_price: 3, selling_price: 4, effective_date: istDate() });
    const sp = await newUser(superAdmin, 'salesperson', 'aud', false);
    await superAdmin.put(`/api/users/${sp.id}`, { mobile: '9000000004' });
    await superAdmin.post(`/api/users/${sp.id}/reset-password`, { password: 'Newpass123' });
    const find = async (action: string, id: number) =>
      ((await superAdmin.get(`/api/audit-logs?action=${action}&limit=100`)).body.data as any[]).find((r) => r.record_id === id);
    expect((await find('RATE_CREATED', rate.body.id)).new_values).toMatchObject({ product_id: product.id, selling_price: '4' });
    expect((await find('USER_REGISTERED', sp.id)).new_values).toMatchObject({ username: sp.username, role: 'salesperson' });
    expect((await find('USER_UPDATED', sp.id)).new_values.mobile).toBe('9000000004');
    const reset = await find('PASSWORD_RESET', sp.id);
    expect(reset).toBeTruthy();
    expect(JSON.stringify(reset)).not.toContain('Newpass123');
  });

  test('a finalised shift is audited with its date and shift name', async ({ superAdmin, day }) => {
    await day.save(day.morning, { stock_received: 1 }, true);
    const rows = (await superAdmin.get('/api/audit-logs?action=SHIFT_FINALIZED&limit=100')).body.data as any[];
    expect(rows.some((r) => r.new_values?.date === day.date && r.new_values?.shift_name === 'Morning')).toBe(true);
  });

  test('filters: by user, table and date; invalid values are 400', async ({ superAdmin }) => {
    const me = (await superAdmin.get('/api/settings/profile')).body;
    const mine = (await superAdmin.get(`/api/audit-logs?userId=${me.id}&limit=20`)).body;
    expect(mine.data.length).toBeGreaterThan(0);
    for (const r of mine.data) expect(r.user_id).toBe(me.id);
    const table = (await superAdmin.get('/api/audit-logs?tableName=customers&limit=20')).body.data as any[];
    for (const r of table) expect(r.table_name).toBe('customers');
    // The server reads these filters as UTC dates, so use the UTC day (it differs from the IST day for part of every night).
    const today = new Date().toISOString().slice(0, 10);
    const dated = (await superAdmin.get(`/api/audit-logs?startDate=${today}&endDate=${today}&limit=5`)).body;
    expect(dated.pagination.total).toBeGreaterThan(0);
    const future = (await superAdmin.get(`/api/audit-logs?startDate=${istDate(30)}&limit=5`)).body;
    expect(future.data).toEqual([]);
    expect((await superAdmin.get('/api/audit-logs?userId=abc')).status).toBe(400);
    expect((await superAdmin.get('/api/audit-logs?startDate=nope')).body.message).toBe('Invalid startDate');
    expect((await superAdmin.get('/api/audit-logs?endDate=nope')).body.message).toBe('Invalid endDate');
  });

  test('paging: newest first, the limit is capped at 100, and the page counts add up', async ({ superAdmin }) => {
    const big = (await superAdmin.get('/api/audit-logs?limit=1000')).body;
    expect(big.pagination.limit).toBe(100);
    const small = (await superAdmin.get('/api/audit-logs?limit=2&page=1')).body;
    expect(small.data).toHaveLength(2);
    expect(small.pagination.totalPages).toBe(Math.ceil(small.pagination.total / 2));
    const stamps = small.data.map((r: any) => Date.parse(r.timestamp));
    expect(stamps[0]).toBeGreaterThanOrEqual(stamps[1]);
    const bad = (await superAdmin.get('/api/audit-logs?page=abc&limit=abc')).body;
    expect(bad.pagination).toMatchObject({ page: 1, limit: 50 });
  });

  test('the filter options list the actions, tables and users present', async ({ superAdmin }) => {
    const res = await superAdmin.get('/api/audit-logs/filters');
    expect(res.status).toBe(200);
    expect(res.body.actions).toContain('LOGIN');
    expect(res.body.tableNames).toContain('users');
    expect(res.body.users[0]).toEqual(expect.objectContaining({ id: expect.any(Number), username: expect.any(String) }));
    expect(res.body.actions).toEqual([...res.body.actions].sort());
  });
});
