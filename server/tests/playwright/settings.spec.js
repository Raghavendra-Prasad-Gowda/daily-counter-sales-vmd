'use strict';

/**
 * Settings API Tests
 * Suite: Settings Routes (/api/settings)
 *
 * Covers: GET/PUT /api/settings/profile, POST /api/settings/change-password,
 *         GET/PUT /api/settings/app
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
const mockBcrypt = { hash: async () => 'hashed_password', compare: async () => true };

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
  mockBcrypt.compare = async () => true;
  mockBcrypt.hash = async () => 'hashed_password';
});

// ─── GET /api/settings/profile ────────────────────────────────────────────────

test.describe('GET /api/settings/profile', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.get('/api/settings/profile');
    expect(res.status()).toBe(403);
  });

  test('returns 200 with profile for an authenticated admin', async ({ request }) => {
    const user = { id: 1, username: 'alice', role: 'admin' };
    mockPrisma.user.findUnique.mockResolvedValue(user);

    const res = await request.get('/api/settings/profile', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.username).toBe('alice');
  });

  test('salesperson can access their own profile', async ({ request }) => {
    const user = { id: 2, username: 'bob', role: 'salesperson' };
    mockPrisma.user.findUnique.mockResolvedValue(user);

    const res = await request.get('/api/settings/profile', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(200);
  });
});

// ─── PUT /api/settings/profile ────────────────────────────────────────────────

test.describe('PUT /api/settings/profile', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.put('/api/settings/profile', {
      data: { mobile: '1234567890' },
    });
    expect(res.status()).toBe(403);
  });

  test('returns 200 when authenticated user updates their profile', async ({ request }) => {
    mockPrisma.user.findUnique.mockResolvedValue({ id: 1, role: 'admin', username: 'alice' });
    mockPrisma.user.update.mockResolvedValue({ id: 1, mobile: '1234567890' });

    const res = await request.put('/api/settings/profile', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { mobile: '1234567890' },
    });

    expect(res.status()).toBe(200);
  });
});

// ─── POST /api/settings/change-password ──────────────────────────────────────

test.describe('POST /api/settings/change-password', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.post('/api/settings/change-password', {
      data: { currentPassword: 'old', newPassword: 'newpass123' },
    });
    expect(res.status()).toBe(403);
  });

  test('returns 200 when authenticated user changes password successfully', async ({ request }) => {
    mockPrisma.user.findUnique.mockResolvedValue({
      id: 1,
      username: 'alice',
      password_hash: 'hashed',
    });
    mockPrisma.user.update.mockResolvedValue({ id: 1 });
    mockBcrypt.compare = async () => true;

    const res = await request.post('/api/settings/change-password', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { currentPassword: 'oldpass', newPassword: 'newpass123' },
    });

    expect(res.status()).toBe(200);
  });

  test('returns 400 when new password is too short', async ({ request }) => {
    const res = await request.post('/api/settings/change-password', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { currentPassword: 'oldpass', newPassword: '123' },
    });

    expect(res.status()).toBe(400);
  });
});

// ─── GET /api/settings/app ────────────────────────────────────────────────────

test.describe('GET /api/settings/app', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.get('/api/settings/app');
    expect(res.status()).toBe(403);
  });

  test('returns 200 with app settings for an authenticated admin', async ({ request }) => {
    mockPrisma.appSettings.findMany.mockResolvedValue([]);

    const res = await request.get('/api/settings/app', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
  });

  test('salesperson can read app settings', async ({ request }) => {
    mockPrisma.appSettings.findMany.mockResolvedValue([]);

    const res = await request.get('/api/settings/app', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(200);
  });
});

// ─── PUT /api/settings/app ────────────────────────────────────────────────────

test.describe('PUT /api/settings/app', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.put('/api/settings/app', {
      data: { shop_name: 'New Shop' },
    });
    expect(res.status()).toBe(403);
  });

  test('returns 403 when salesperson tries to update app settings', async ({ request }) => {
    const res = await request.put('/api/settings/app', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
      data: { shop_name: 'New Shop' },
    });

    expect(res.status()).toBe(403);
    const body = await res.json();
    expect(body.message).toMatch(/require admin/i);
  });

  test('returns 200 when admin updates app settings', async ({ request }) => {
    mockPrisma.appSettings.upsert.mockResolvedValue({
      setting_key: 'shop_name',
      setting_value: 'New Shop',
    });
    mockPrisma.$transaction.mockResolvedValue([]);

    const res = await request.put('/api/settings/app', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { shop_name: 'New Shop' },
    });

    expect(res.status()).toBe(200);
  });
});
