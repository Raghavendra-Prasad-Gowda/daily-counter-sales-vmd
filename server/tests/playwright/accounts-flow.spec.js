'use strict';

/**
 * Accounts — behavioural tests for auth, users and settings on an in-memory
 * user table: privilege rules (admin vs super admin), password handling,
 * audit trail, and what the API refuses to leak.
 */

const { expect } = require('@playwright/test');
const jwt = require('jsonwebtoken');
const { setupSuite } = require('../helpers/test-setup');
const { installFakeDb, standardSeed } = require('../helpers/fake-db');

const { test, ctx, makeAdminToken, makeSuperAdminToken, makeSalespersonToken, makeToken } = setupSuite();

const adminAuth = () => ({ Authorization: `Bearer ${makeAdminToken()}` });          // id 1, regular admin
const superAuth = () => ({ Authorization: `Bearer ${makeSuperAdminToken()}` });     // id 1, super admin
const salesAuth = () => ({ Authorization: `Bearer ${makeSalespersonToken()}` });    // id 2

let db;
let counts; // related-record counts per user id, used by DELETE

const user = (over) => ({
  password_hash: 'stored_hash', mobile: null, shift_id: null, is_active: true, is_super_admin: false,
  created_at: new Date(), updated_at: new Date(), ...over,
});

test.beforeEach(() => {
  counts = {};
  db = installFakeDb(ctx.mockPrisma, standardSeed({
    users: [
      user({ id: 1, username: 'boss', role: 'admin', is_super_admin: true }),
      user({ id: 2, username: 'sales', role: 'salesperson', shift_id: 1 }),
      user({ id: 3, username: 'manager', role: 'admin' }),
      user({ id: 4, username: 'inactive', role: 'salesperson', is_active: false }),
    ],
  }));
  const m = ctx.mockPrisma;
  // Honour Prisma `select` so the tests prove what the controllers really expose
  const pick = (row, select) => (select
    ? Object.fromEntries(Object.entries(select).filter(([, v]) => v).map(([k]) => [k, row[k]]))
    : row);
  const withShift = (u) => (u ? { ...u, shift: db.shifts.find((s) => s.id === u.shift_id) || null } : null);

  m.user.findUnique.mockImplementation(async ({ where, select }) => {
    const u = db.users.find((x) => (where.id !== undefined ? x.id === where.id : x.username === where.username));
    if (!u) return null;
    return pick({ ...withShift(u), _count: { inventory_entries: 0, inventory_locks: 0, audit_logs: 0, ...(counts[u.id] || {}) } }, select);
  });
  m.user.findFirst.mockImplementation(async ({ where }) =>
    db.users.find((x) => x.username === where.username && x.id !== where.NOT?.id) || null);
  m.user.findMany.mockImplementation(async ({ where = {}, select }) =>
    db.users.filter((u) => (where.is_super_admin === undefined || u.is_super_admin === where.is_super_admin)
      && (!where.NOT || u.id !== where.NOT.id)).map((u) => pick(withShift(u), select)));
  m.user.create.mockImplementation(async ({ data }) => {
    const row = user({ id: 100 + db.users.length, ...data });
    db.users.push(row);
    return row;
  });
  m.user.update.mockImplementation(async ({ where, data }) => {
    const u = db.users.find((x) => x.id === where.id);
    if (!u) throw Object.assign(new Error('nf'), { code: 'P2025' });
    Object.entries(data).forEach(([k, v]) => { if (v !== undefined) u[k] = v; });
    return withShift(u);
  });
  m.user.delete.mockImplementation(async ({ where }) => {
    db.users = db.users.filter((x) => x.id !== where.id);
    return {};
  });
  m.appSettings.findMany.mockImplementation(async () => db.settings || []);
  m.appSettings.upsert.mockImplementation(async ({ where, create }) => {
    db.settings = db.settings || [];
    const existing = db.settings.find((s) => s.setting_key === where.setting_key);
    if (existing) existing.setting_value = create.setting_value;
    else db.settings.push(create);
    return create;
  });
});

const actions = () => db.auditLogs.map((a) => a.action);

// ─── POST /api/auth/login ────────────────────────────────────────────────────

test.describe('POST /api/auth/login', () => {
  test('issues a signed JWT, an httpOnly cookie and the user profile — never the hash', async ({ request }) => {
    ctx.mockBcrypt.compare = async (plain, hash) => plain === 'secret123' && hash === 'stored_hash';
    const res = await request.post('/api/auth/login', { data: { username: 'manager', password: 'secret123' } });
    expect(res.status()).toBe(200);

    const body = await res.json();
    expect(body).toMatchObject({ id: 3, username: 'manager', role: 'admin', isSuperAdmin: false });
    expect(JSON.stringify(body)).not.toContain('stored_hash');

    const claims = jwt.verify(body.accessToken, 'test-secret-for-ci');
    expect(claims).toMatchObject({ id: 3, role: 'admin', isSuperAdmin: false });
    expect(claims.exp - claims.iat).toBe(7200);

    const cookie = res.headers()['set-cookie'];
    expect(cookie).toMatch(/token=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(actions()).toContain('LOGIN');
  });

  test('returns the shift for a salesperson', async ({ request }) => {
    ctx.mockBcrypt.compare = async () => true;
    const body = await (await request.post('/api/auth/login', { data: { username: 'sales', password: 'x' } })).json();
    expect(body.shift).toMatchObject({ id: 1, name: 'Morning', is_last_shift: false });
  });

  test('unknown user and wrong password give the same 401 message and are audited', async ({ request }) => {
    ctx.mockBcrypt.compare = async () => false;
    const unknown = await request.post('/api/auth/login', { data: { username: 'nobody', password: 'x' } });
    const wrong = await request.post('/api/auth/login', { data: { username: 'manager', password: 'bad' } });
    expect(unknown.status()).toBe(401);
    expect(wrong.status()).toBe(401);
    expect((await unknown.json()).message).toBe((await wrong.json()).message);
    expect(actions().filter((a) => a === 'FAILED_LOGIN')).toHaveLength(2);
    expect(db.auditLogs.every((a) => a.outcome === 'FAILURE')).toBe(true);
  });

  test('an inactive account is refused with 401 even with the right password', async ({ request }) => {
    ctx.mockBcrypt.compare = async () => true;
    const res = await request.post('/api/auth/login', { data: { username: 'inactive', password: 'x' } });
    expect(res.status()).toBe(401);
    expect((await res.json()).message).toMatch(/inactive/i);
    expect(res.headers()['set-cookie']).toBeUndefined();
  });

  test('requires username and password', async ({ request }) => {
    expect((await request.post('/api/auth/login', { data: {} })).status()).toBe(400);
    expect((await request.post('/api/auth/login', { data: { username: 'a' } })).status()).toBe(400);
    expect((await request.post('/api/auth/login', { data: { password: 'a' } })).status()).toBe(400);
  });
});

// ─── POST /api/auth/logout & register ────────────────────────────────────────

test.describe('POST /api/auth/logout', () => {
  test('clears the cookie and records the logout', async ({ request }) => {
    const res = await request.post('/api/auth/logout', { headers: salesAuth() });
    expect(res.status()).toBe(200);
    expect(res.headers()['set-cookie']).toMatch(/token=;/);
    expect(actions()).toContain('LOGOUT');
  });
});

test.describe('POST /api/auth/register', () => {
  const body = (over = {}) => ({ username: 'newbie', password: 'longenough1', role: 'salesperson', shift_id: 2, ...over });

  test('admin creates a salesperson; the password is hashed and not echoed', async ({ request }) => {
    const res = await request.post('/api/auth/register', { headers: adminAuth(), data: body() });
    expect(res.status()).toBe(201);
    expect(JSON.stringify(await res.json())).not.toContain('longenough1');
    const created = db.users.find((u) => u.username === 'newbie');
    expect(created).toMatchObject({ role: 'salesperson', shift_id: 2, password_hash: 'hashed_password' });
    expect(actions()).toContain('USER_REGISTERED');
  });

  test('regular admin cannot create an admin; super admin can', async ({ request }) => {
    expect((await request.post('/api/auth/register', { headers: adminAuth(), data: body({ role: 'admin' }) })).status()).toBe(403);
    expect(db.users.find((u) => u.username === 'newbie')).toBeUndefined();
    expect((await request.post('/api/auth/register', { headers: superAuth(), data: body({ role: 'admin' }) })).status()).toBe(201);
  });

  test('rejects duplicate usernames and weak input', async ({ request }) => {
    expect((await request.post('/api/auth/register', { headers: adminAuth(), data: body({ username: 'sales' }) })).status()).toBe(400);
    expect((await request.post('/api/auth/register', { headers: adminAuth(), data: body({ password: 'short' }) })).status()).toBe(400);
    expect((await request.post('/api/auth/register', { headers: adminAuth(), data: body({ username: '' }) })).status()).toBe(400);
    expect((await request.post('/api/auth/register', { headers: adminAuth(), data: body({ role: 'owner' }) })).status()).toBe(400);
  });
});

// ─── /api/users ──────────────────────────────────────────────────────────────

test.describe('GET /api/users', () => {
  test('regular admin: excludes self and hides super admins', async ({ request }) => {
    const users = await (await request.get('/api/users', { headers: { Authorization: `Bearer ${makeToken(3, 'admin', false)}` } })).json();
    expect(users.map((u) => u.username).sort()).toEqual(['inactive', 'sales']);
    users.forEach((u) => expect(u).not.toHaveProperty('password_hash'));
  });

  test('super admin sees other admins but not themself', async ({ request }) => {
    const users = await (await request.get('/api/users', { headers: superAuth() })).json();
    expect(users.map((u) => u.username).sort()).toEqual(['inactive', 'manager', 'sales']);
  });
});

test.describe('PUT /api/users/:id', () => {
  const regularAdmin = () => ({ Authorization: `Bearer ${makeToken(3, 'admin', false)}` });

  test('admin updates a salesperson and the change is audited with before/after', async ({ request }) => {
    const res = await request.put('/api/users/2', { headers: regularAdmin(), data: { mobile: '9000000000', shift_id: 2 } });
    expect(res.status()).toBe(200);
    expect(db.users.find((u) => u.id === 2)).toMatchObject({ mobile: '9000000000', shift_id: 2 });
    const log = db.auditLogs.find((a) => a.action === 'USER_UPDATED');
    expect(JSON.parse(log.old_values).shift_id).toBe(1);
    expect(JSON.parse(log.new_values).shift_id).toBe(2);
  });

  test('regular admin cannot edit a super admin', async ({ request }) => {
    const res = await request.put('/api/users/1', { headers: regularAdmin(), data: { is_active: false } });
    expect(res.status()).toBe(403);
    expect(db.users.find((u) => u.id === 1).is_active).toBe(true);
  });

  test('role changes: only super admin may promote; regular admin may only assign salesperson', async ({ request }) => {
    expect((await request.put('/api/users/2', { headers: regularAdmin(), data: { role: 'admin' } })).status()).toBe(403);
    expect((await request.put('/api/users/3', { headers: regularAdmin(), data: { role: 'salesperson' } })).status()).toBe(200);
    expect((await request.put('/api/users/2', { headers: superAuth(), data: { role: 'admin' } })).status()).toBe(200);
  });

  test('rejects a username that belongs to someone else, allows keeping your own', async ({ request }) => {
    expect((await request.put('/api/users/2', { headers: regularAdmin(), data: { username: 'manager' } })).status()).toBe(400);
    expect((await request.put('/api/users/2', { headers: regularAdmin(), data: { username: 'sales' } })).status()).toBe(200);
  });

  test('can deactivate and reactivate a user', async ({ request }) => {
    await request.put('/api/users/2', { headers: regularAdmin(), data: { is_active: false } });
    expect(db.users.find((u) => u.id === 2).is_active).toBe(false);
    await request.put('/api/users/2', { headers: regularAdmin(), data: { is_active: true } });
    expect(db.users.find((u) => u.id === 2).is_active).toBe(true);
  });

  test('404 for unknown user, 400 for a bad id or invalid body', async ({ request }) => {
    expect((await request.put('/api/users/99', { headers: adminAuth(), data: { mobile: '1' } })).status()).toBe(404);
    expect((await request.put('/api/users/abc', { headers: adminAuth(), data: {} })).status()).toBe(400);
    expect((await request.put('/api/users/2', { headers: adminAuth(), data: { role: 'owner' } })).status()).toBe(400);
    expect((await request.put('/api/users/2', { headers: adminAuth(), data: { mobile: 'x'.repeat(21) } })).status()).toBe(400);
  });
});

test.describe('POST /api/users/:id/reset-password', () => {
  const regularAdmin = () => ({ Authorization: `Bearer ${makeToken(3, 'admin', false)}` });

  test('resets a salesperson password with a fresh hash and audits it', async ({ request }) => {
    const res = await request.post('/api/users/2/reset-password', { headers: regularAdmin(), data: { password: 'brandnew123' } });
    expect(res.status()).toBe(200);
    expect(db.users.find((u) => u.id === 2).password_hash).toBe('hashed_password');
    expect(actions()).toContain('PASSWORD_RESET');
    expect(JSON.stringify(db.auditLogs)).not.toContain('brandnew123');
  });

  test('SECURITY: a regular admin cannot reset a super admin password', async ({ request }) => {
    const res = await request.post('/api/users/1/reset-password', { headers: regularAdmin(), data: { password: 'takeover123' } });
    expect(res.status()).toBe(403);
    expect(db.users.find((u) => u.id === 1).password_hash).toBe('stored_hash');
    expect(actions()).not.toContain('PASSWORD_RESET');
  });

  test('a super admin can reset any password', async ({ request }) => {
    const res = await request.post('/api/users/3/reset-password', { headers: superAuth(), data: { password: 'brandnew123' } });
    expect(res.status()).toBe(200);
  });

  test('404 for unknown user; 400 for short password or bad id', async ({ request }) => {
    expect((await request.post('/api/users/99/reset-password', { headers: adminAuth(), data: { password: 'brandnew123' } })).status()).toBe(404);
    expect((await request.post('/api/users/2/reset-password', { headers: adminAuth(), data: { password: 'short' } })).status()).toBe(400);
    expect((await request.post('/api/users/abc/reset-password', { headers: adminAuth(), data: { password: 'brandnew123' } })).status()).toBe(400);
  });
});

test.describe('DELETE /api/users/:id', () => {
  test('deletes a user with no history and audits it', async ({ request }) => {
    const res = await request.delete('/api/users/2', { headers: adminAuth() });
    expect(res.status()).toBe(200);
    expect(db.users.find((u) => u.id === 2)).toBeUndefined();
    expect(actions()).toContain('USER_DELETED');
  });

  test('refuses to delete a user that has inventory, lock or audit records', async ({ request }) => {
    for (const key of ['inventory_entries', 'inventory_locks', 'audit_logs']) {
      counts = { 2: { [key]: 1 } };
      const res = await request.delete('/api/users/2', { headers: adminAuth() });
      expect(res.status(), key).toBe(400);
      expect((await res.json()).message).toMatch(/deactivate/i);
    }
    expect(db.users.find((u) => u.id === 2)).toBeDefined();
  });

  test('nobody — not even a super admin — can delete a super admin', async ({ request }) => {
    db.users.push(user({ id: 7, username: 'boss2', role: 'admin', is_super_admin: true }));
    expect((await request.delete('/api/users/7', { headers: superAuth() })).status()).toBe(403);
    expect((await request.delete('/api/users/7', { headers: adminAuth() })).status()).toBe(403);
    expect(db.users.find((u) => u.id === 7)).toBeDefined();
  });

  test('404 for unknown user, 400 for a bad id', async ({ request }) => {
    expect((await request.delete('/api/users/99', { headers: adminAuth() })).status()).toBe(404);
    expect((await request.delete('/api/users/abc', { headers: adminAuth() })).status()).toBe(400);
  });
});

// ─── /api/settings ───────────────────────────────────────────────────────────

test.describe('settings: profile', () => {
  test('GET returns the profile without the password hash', async ({ request }) => {
    const body = await (await request.get('/api/settings/profile', { headers: salesAuth() })).json();
    expect(body.username).toBe('sales');
    expect(JSON.stringify(body)).not.toContain('stored_hash');
  });

  test('GET 404 when the token user no longer exists', async ({ request }) => {
    const res = await request.get('/api/settings/profile', { headers: { Authorization: `Bearer ${makeToken(999)}` } });
    expect(res.status()).toBe(404);
  });

  test('PUT: admin can change username and mobile', async ({ request }) => {
    const res = await request.put('/api/settings/profile', { headers: { Authorization: `Bearer ${makeToken(3, 'admin')}` }, data: { username: 'manager2', mobile: '9111111111' } });
    expect(res.status()).toBe(200);
    expect(db.users.find((u) => u.id === 3)).toMatchObject({ username: 'manager2', mobile: '9111111111' });
    expect(actions()).toContain('PROFILE_UPDATED');
  });

  test('PUT: salesperson can change mobile but not username', async ({ request }) => {
    expect((await request.put('/api/settings/profile', { headers: salesAuth(), data: { mobile: '9222222222' } })).status()).toBe(200);
    const res = await request.put('/api/settings/profile', { headers: salesAuth(), data: { username: 'renamed' } });
    expect(res.status()).toBe(403);
    expect(db.users.find((u) => u.id === 2).username).toBe('sales');
    // sending the unchanged username is harmless
    expect((await request.put('/api/settings/profile', { headers: salesAuth(), data: { username: 'sales' } })).status()).toBe(200);
  });

  test('PUT: duplicate username (P2002) returns 400; invalid body returns 400', async ({ request }) => {
    ctx.mockPrisma.user.update.mockRejectedValue(Object.assign(new Error('dup'), { code: 'P2002' }));
    const dup = await request.put('/api/settings/profile', { headers: { Authorization: `Bearer ${makeToken(3, 'admin')}` }, data: { username: 'sales' } });
    expect(dup.status()).toBe(400);
    expect((await request.put('/api/settings/profile', { headers: adminAuth(), data: { mobile: 'x'.repeat(21) } })).status()).toBe(400);
  });
});

test.describe('settings: change password', () => {
  test('changes the password when the current one is correct', async ({ request }) => {
    ctx.mockBcrypt.compare = async (plain) => plain === 'oldpass123';
    const res = await request.post('/api/settings/change-password', { headers: salesAuth(), data: { currentPassword: 'oldpass123', newPassword: 'newpass1234' } });
    expect(res.status()).toBe(200);
    expect(db.users.find((u) => u.id === 2).password_hash).toBe('hashed_password');
    expect(actions()).toContain('PASSWORD_CHANGED');
  });

  test('rejects a wrong current password and leaves the hash untouched', async ({ request }) => {
    ctx.mockBcrypt.compare = async () => false;
    const res = await request.post('/api/settings/change-password', { headers: salesAuth(), data: { currentPassword: 'nope', newPassword: 'newpass1234' } });
    expect(res.status()).toBe(400);
    expect(db.users.find((u) => u.id === 2).password_hash).toBe('stored_hash');
  });

  test('validates the new password and body; 404 when the user is gone', async ({ request }) => {
    ctx.mockBcrypt.compare = async () => true;
    expect((await request.post('/api/settings/change-password', { headers: salesAuth(), data: { currentPassword: 'a', newPassword: 'short' } })).status()).toBe(400);
    expect((await request.post('/api/settings/change-password', { headers: salesAuth(), data: {} })).status()).toBe(400);
    const gone = await request.post('/api/settings/change-password', { headers: { Authorization: `Bearer ${makeToken(999)}` }, data: { currentPassword: 'a', newPassword: 'newpass1234' } });
    expect(gone.status()).toBe(404);
  });
});

test.describe('settings: app settings', () => {
  test('GET returns parsed JSON values and falls back to raw strings', async ({ request }) => {
    db.settings = [
      { setting_key: 'shop_open', setting_value: 'true' },
      { setting_key: 'limits', setting_value: '{"max":5}' },
      { setting_key: 'greeting', setting_value: 'hello there' },
    ];
    const body = await (await request.get('/api/settings/app', { headers: salesAuth() })).json();
    expect(body).toEqual({ shop_open: true, limits: { max: 5 }, greeting: 'hello there' });
  });

  test('PUT stores scalars as strings and objects as JSON, updates existing keys, and audits', async ({ request }) => {
    db.settings = [{ setting_key: 'greeting', setting_value: 'old' }];
    const res = await request.put('/api/settings/app', { headers: adminAuth(), data: { greeting: 'new', limits: { max: 9 }, count: 3 } });
    expect(res.status()).toBe(200);
    const map = Object.fromEntries(db.settings.map((s) => [s.setting_key, s.setting_value]));
    expect(map).toEqual({ greeting: 'new', limits: '{"max":9}', count: '3' });
    expect(JSON.parse(db.auditLogs.find((a) => a.action === 'SETTINGS_UPDATED').new_values).keys_updated).toEqual(['greeting', 'limits', 'count']);
  });

  test('PUT rejects a non-object body with 400', async ({ request }) => {
    expect((await request.put('/api/settings/app', { headers: adminAuth(), data: [1, 2] })).status()).toBe(400);
    expect((await request.put('/api/settings/app', { headers: adminAuth(), data: 'text' })).status()).toBe(400);
  });
});
