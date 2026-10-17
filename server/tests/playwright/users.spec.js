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
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.get('/api/users');
    expect(res.status()).toBe(403);
  });

  test('returns 403 when salesperson tries to list users', async ({ request }) => {
    const res = await request.get('/api/users', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(403);
    const body = await res.json();
    expect(body.message).toMatch(/require admin/i);
  });

  test('returns 200 with user list when admin requests', async ({ request }) => {
    const users = [{ id: 2, username: 'bob', role: 'salesperson' }];
    ctx.mockPrisma.user.findMany.mockResolvedValue(users);

    const res = await request.get('/api/users', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual(users);
  });
});

// ─── PUT /api/users/:id ───────────────────────────────────────────────────────

test.describe('PUT /api/users/:id', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.put('/api/users/2', { data: { is_active: false } });
    expect(res.status()).toBe(403);
  });

  test('returns 403 when salesperson tries to update a user', async ({ request }) => {
    const res = await request.put('/api/users/2', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
      data: { is_active: false },
    });

    expect(res.status()).toBe(403);
  });

  test('returns 200 when admin updates a user', async ({ request }) => {
    const updated = { id: 2, username: 'bob', is_active: false };
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ id: 2, is_super_admin: false, role: 'salesperson' });
    ctx.mockPrisma.user.findFirst.mockResolvedValue(null);
    ctx.mockPrisma.user.update.mockResolvedValue(updated);

    const res = await request.put('/api/users/2', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { is_active: false },
    });

    expect(res.status()).toBe(200);
  });

  test('returns 404 when user is not found', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(null);

    const res = await request.put('/api/users/999', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { is_active: false },
    });

    expect(res.status()).toBe(404);
  });

  test('returns 400 when username already taken by another user', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ id: 2, is_super_admin: false, role: 'salesperson' });
    ctx.mockPrisma.user.findFirst.mockResolvedValue({ id: 99 }); // different user with same username

    const res = await request.put('/api/users/2', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { username: 'taken' },
    });

    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toMatch(/already exists/i);
  });
});

// ─── POST /api/users/:id/reset-password ──────────────────────────────────────

test.describe('POST /api/users/:id/reset-password', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.post('/api/users/2/reset-password', {
      data: { password: 'newpass123' },
    });
    expect(res.status()).toBe(403);
  });

  test('returns 403 when salesperson tries to reset another user password', async ({ request }) => {
    const res = await request.post('/api/users/2/reset-password', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
      data: { password: 'newpass123' },
    });

    expect(res.status()).toBe(403);
  });

  test('returns 200 when admin resets a user password', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ is_super_admin: false });
    ctx.mockPrisma.user.update.mockResolvedValue({ id: 2 });

    const res = await request.post('/api/users/2/reset-password', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { password: 'newpass123' },
    });

    expect(res.status()).toBe(200);
  });

  test('returns 400 when the new password is too short', async ({ request }) => {
    const res = await request.post('/api/users/2/reset-password', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { password: '123' },
    });

    expect(res.status()).toBe(400);
  });

  test('returns 404 when user is not found (P2025)', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ is_super_admin: false });
    const notFound = Object.assign(new Error('Not found'), { code: 'P2025' });
    ctx.mockPrisma.user.update.mockRejectedValue(notFound);

    const res = await request.post('/api/users/999/reset-password', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { password: 'newpass123' },
    });

    expect(res.status()).toBe(404);
  });
});

// ─── DELETE /api/users/:id ────────────────────────────────────────────────────

test.describe('DELETE /api/users/:id', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.delete('/api/users/2');
    expect(res.status()).toBe(403);
  });

  test('returns 403 when salesperson tries to delete a user', async ({ request }) => {
    const res = await request.delete('/api/users/2', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(403);
  });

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

  test('returns 404 when user is not found', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(null);

    const res = await request.delete('/api/users/999', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(404);
  });
});
