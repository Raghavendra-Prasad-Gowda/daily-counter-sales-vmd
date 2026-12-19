'use strict';

/**
 * Users API Tests
 * Suite: User Management Routes (/api/users)
 *
 * Covers: GET /api/users, PUT /api/users/:id,
 *         POST /api/users/:id/reset-password, DELETE /api/users/:id
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');

const { test, ctx, makeAdminToken, makeSalespersonToken } = setupSuite();

// ─── GET /api/users ───────────────────────────────────────────────────────────

test.describe('GET /api/users', () => {


});

// ─── PUT /api/users/:id ───────────────────────────────────────────────────────

test.describe('PUT /api/users/:id', () => {




});

// ─── POST /api/users/:id/reset-password ──────────────────────────────────────

test.describe('POST /api/users/:id/reset-password', () => {




});

// ─── DELETE /api/users/:id ────────────────────────────────────────────────────

test.describe('DELETE /api/users/:id', () => {


  test('returns 200 when admin deletes a user with no related records', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({
      id: 2,
      username: 'bob',
      is_super_admin: false,
      _count: { inventory_entries: 0, inventory_locks: 0, audit_logs: 0 },
    });
    ctx.mockPrisma.user.delete.mockResolvedValue({ id: 2 });

    const res = await request.delete('/api/users/2', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
  });

  test('returns 403 when admin tries to delete a super admin', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({
      id: 3,
      username: 'superadmin',
      is_super_admin: true,
      _count: { inventory_entries: 0, inventory_locks: 0, audit_logs: 0 },
    });

    const res = await request.delete('/api/users/3', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(403);
    const body = await res.json();
    expect(body.message).toMatch(/cannot delete super admin/i);
  });

  test('returns 400 when user has related records', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({
      id: 2,
      username: 'bob',
      is_super_admin: false,
      _count: { inventory_entries: 5, inventory_locks: 0, audit_logs: 0 },
    });

    const res = await request.delete('/api/users/2', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toMatch(/deactivate/i);
  });

});
