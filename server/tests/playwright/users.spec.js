'use strict';

/**
 * Users API Tests
 * Suite: User Management Routes (/api/users)
 *
 * Covers: GET /api/users, PUT /api/users/:id,
 *         POST /api/users/:id/reset-password, DELETE /api/users/:id
 */

process.env.JWT_SECRET = 'test-secret-for-ci';
process.env.NODE_ENV = 'test';

const { test: base, expect } = require('@playwright/test');
const jwt = require('jsonwebtoken');
const { createMockPrisma } = require('../helpers/create-mock-prisma');
const { createTestServer } = require('../helpers/create-test-server');

const SECRET = 'test-secret-for-ci';

const makeAdminToken = () =>
  jwt.sign({ id: 1, role: 'admin', isSuperAdmin: false }, SECRET, { expiresIn: '1h' });

const makeSalespersonToken = () =>
  jwt.sign({ id: 2, role: 'salesperson', isSuperAdmin: false }, SECRET, { expiresIn: '1h' });

let serverBaseURL;
let stopServer;
let mockPrisma;
const mockBcrypt = { hash: async () => 'hashed_password', compare: async () => false };

const test = base.extend({
  request: async ({ playwright }, use) => {
    const ctx = await playwright.request.newContext({ baseURL: serverBaseURL });
    await use(ctx);
    await ctx.dispose();
  },
});

test.beforeAll(async () => {
  mockPrisma = createMockPrisma();
  ({ baseURL: serverBaseURL, stop: stopServer } = await createTestServer(mockPrisma, mockBcrypt));
});

test.afterAll(async () => {
  await stopServer();
});

test.beforeEach(() => {
  mockPrisma.reset();
});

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
    mockPrisma.user.findMany.mockResolvedValue(users);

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
    mockPrisma.user.findUnique.mockResolvedValue({ id: 2, is_super_admin: false, role: 'salesperson' });
    mockPrisma.user.findFirst.mockResolvedValue(null);
    mockPrisma.user.update.mockResolvedValue(updated);

    const res = await request.put('/api/users/2', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { is_active: false },
    });

    expect(res.status()).toBe(200);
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
    mockPrisma.user.update.mockResolvedValue({ id: 2 });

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

  test('returns 200 when admin deletes a user', async ({ request }) => {
    mockPrisma.user.findUnique.mockResolvedValue({
      id: 2,
      username: 'bob',
      is_super_admin: false,
      _count: { inventory_entries: 0, inventory_locks: 0, audit_logs: 0 },
    });
    mockPrisma.user.delete.mockResolvedValue({ id: 2 });

    const res = await request.delete('/api/users/2', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
  });
});
