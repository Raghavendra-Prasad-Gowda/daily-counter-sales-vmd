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




});

// ─── POST /api/auth/logout & register ────────────────────────────────────────

test.describe('POST /api/auth/logout', () => {
});

test.describe('POST /api/auth/register', () => {
  const body = (over = {}) => ({ username: 'newbie', password: 'longenough1', role: 'salesperson', shift_id: 2, ...over });



});

// ─── /api/users ──────────────────────────────────────────────────────────────

test.describe('GET /api/users', () => {

});

test.describe('PUT /api/users/:id', () => {
  const regularAdmin = () => ({ Authorization: `Bearer ${makeToken(3, 'admin', false)}` });






});

test.describe('POST /api/users/:id/reset-password', () => {
  const regularAdmin = () => ({ Authorization: `Bearer ${makeToken(3, 'admin', false)}` });




});

test.describe('DELETE /api/users/:id', () => {



});

// ─── /api/settings ───────────────────────────────────────────────────────────

test.describe('settings: profile', () => {

  test('GET 404 when the token user no longer exists', async ({ request }) => {
    const res = await request.get('/api/settings/profile', { headers: { Authorization: `Bearer ${makeToken(999)}` } });
    expect(res.status()).toBe(404);
  });



});

test.describe('settings: change password', () => {


});

test.describe('settings: app settings', () => {


});
