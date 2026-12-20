'use strict';

/**
 * Auth + user-management behaviour tests.
 *
 * Complements auth.spec.js / users.spec.js (status-code level) with assertions
 * on cookies, tokens, audit records, role rules and what gets written to the DB.
 */

const { expect } = require('@playwright/test');
const jwt = require('jsonwebtoken');
const { setupSuite } = require('../helpers/test-setup');
const { bearer, recorder } = require('../helpers/fixtures');

const { test, ctx, makeAdminToken, makeSuperAdminToken, makeSalespersonToken } = setupSuite();

let audit;
test.beforeEach(() => {
  audit = recorder();
  ctx.mockPrisma.auditLog.create.mockImplementation(audit);
});

const auditData = (i = 0) => audit.calls[i][0].data;

// ─── POST /api/auth/login ─────────────────────────────────────────────────────

test.describe('POST /api/auth/login — behaviour', () => {
  const shift = { id: 3, name: 'Evening', login_time: '17:00', display_order: 3, is_last_shift: true, extra: 'x' };
  const user = (extra = {}) => ({
    id: 10, username: 'alice', password_hash: 'HASH', role: 'salesperson', is_active: true,
    is_super_admin: false, mobile: '99', shift, ...extra,
  });







});

// ─── POST /api/auth/logout ────────────────────────────────────────────────────

test.describe('POST /api/auth/logout', () => {

});

// ─── POST /api/auth/register ──────────────────────────────────────────────────

test.describe('POST /api/auth/register — role rules and persistence', () => {
  let created;
  test.beforeEach(() => {
    created = recorder(async ({ data }) => ({ id: 50, ...data }));
    ctx.mockPrisma.user.create.mockImplementation(created);
    ctx.mockPrisma.user.findUnique.mockResolvedValue(null);
  });

  const post = (request, data, token) => request.post('/api/auth/register', { headers: bearer(token), data });









});

// ─── GET /api/users ───────────────────────────────────────────────────────────

test.describe('GET /api/users', () => {

});

// ─── PUT /api/users/:id ───────────────────────────────────────────────────────

test.describe('PUT /api/users/:id — rules', () => {
  const target = (extra = {}) => ({
    is_super_admin: false, role: 'salesperson', username: 'bob', mobile: '1', shift_id: 1, is_active: true, ...extra,
  });
  let updater;
  test.beforeEach(() => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(target());
    ctx.mockPrisma.user.findFirst.mockResolvedValue(null);
    updater = recorder(async ({ data }) => ({ id: 2, username: 'bob', mobile: '1', role: 'salesperson', shift_id: 1, is_active: true, ...data }));
    ctx.mockPrisma.user.update.mockImplementation(updater);
  });
  const put = (request, data, token = makeAdminToken(), id = 2) =>
    request.put(`/api/users/${id}`, { headers: bearer(token), data });















  test('a database error while re-checking a super-admin token is a 500, not a pass', async ({ request }) => {
    ctx.mockPrisma.user.count.mockRejectedValue(new Error('db down'));
    expect((await request.get('/api/audit-logs', { headers: bearer(makeSuperAdminToken()) })).status()).toBe(500);
  });

});

// ─── POST /api/users/:id/reset-password ───────────────────────────────────────

test.describe('POST /api/users/:id/reset-password', () => {

});

// ─── DELETE /api/users/:id ────────────────────────────────────────────────────

test.describe('DELETE /api/users/:id — referential protection', () => {
  const user = (counts = {}, extra = {}) => ({
    username: 'bob', is_super_admin: false,
    _count: { inventory_entries: 0, inventory_locks: 0, audit_logs: 0, ...counts }, ...extra,
  });
  const del = (request, id = 2) => request.delete(`/api/users/${id}`, { headers: bearer(makeAdminToken()) });

  for (const key of ['inventory_entries', 'inventory_locks', 'audit_logs']) {
  }



});

// ─── Known gaps (documented, skipped until fixed) ─────────────────────────────
// CLAUDE.md §4.5/§8.9: "Only super-admins can modify super-admins" and "no code path may
// delete or demote a super-admin". These tests encode that contract; they currently FAIL
// against the implementation, so they are marked fixme (see the audit report).

test.describe('Super-admin protection gaps', () => {

  test.fixme('a super admin must not be demoted or deactivated through PUT /api/users/:id', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ is_super_admin: true, role: 'admin', username: 'root', mobile: null, shift_id: null, is_active: true });
    const updater = recorder(async () => ({ id: 3 }));
    ctx.mockPrisma.user.update.mockImplementation(updater);
    const res = await request.put('/api/users/3', { headers: bearer(makeSuperAdminToken()), data: { role: 'salesperson', is_active: false } });
    expect(res.status()).toBe(403);
    expect(updater.calls).toHaveLength(0);
  });
});
