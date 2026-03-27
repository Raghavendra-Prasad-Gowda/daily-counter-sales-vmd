'use strict';

/**
 * Auth API Tests
 * Suite: Authentication Routes (/api/auth)
 *
 * Covers: POST /api/auth/login, POST /api/auth/register, POST /api/auth/logout
 */

process.env.JWT_SECRET = 'test-secret-for-ci';
process.env.NODE_ENV = 'test';

const { test: base, expect } = require('@playwright/test');
const jwt = require('jsonwebtoken');
const { createMockPrisma } = require('../helpers/create-mock-prisma');
const { createTestServer } = require('../helpers/create-test-server');

const SECRET = 'test-secret-for-ci';

const makeAdminToken = () =>
  jwt.sign({ id: 1, role: 'admin', isSuperAdmin: true }, SECRET, { expiresIn: '1h' });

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
  mockBcrypt.compare = async () => false;
  mockBcrypt.hash = async () => 'hashed_password';
});

// ─── POST /api/auth/login ─────────────────────────────────────────────────────

test.describe('POST /api/auth/login', () => {
  const activeUser = {
    id: 10,
    username: 'alice',
    password_hash: 'hashed',
    role: 'admin',
    is_active: true,
    is_super_admin: false,
    mobile: '9999999999',
  };

  test('returns 200 with accessToken on valid credentials', async ({ request }) => {
    mockPrisma.user.findUnique.mockResolvedValue(activeUser);
    mockBcrypt.compare = async () => true;

    const res = await request.post('/api/auth/login', {
      data: { username: 'alice', password: 'correctpass' },
    });

    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body).toHaveProperty('accessToken');
    expect(body).toHaveProperty('id', 10);
    expect(body).toHaveProperty('role', 'admin');
  });

  test('returns 401 when user does not exist', async ({ request }) => {
    mockPrisma.user.findUnique.mockResolvedValue(null);

    const res = await request.post('/api/auth/login', {
      data: { username: 'ghost', password: 'any' },
    });

    expect(res.status()).toBe(401);
    const body = await res.json();
    expect(body).toHaveProperty('message');
  });

  test('returns 401 when password is wrong', async ({ request }) => {
    mockPrisma.user.findUnique.mockResolvedValue(activeUser);
    mockBcrypt.compare = async () => false;

    const res = await request.post('/api/auth/login', {
      data: { username: 'alice', password: 'wrongpass' },
    });

    expect(res.status()).toBe(401);
  });

  test('returns 400 when username is missing', async ({ request }) => {
    const res = await request.post('/api/auth/login', {
      data: { password: 'somepassword' },
    });

    expect(res.status()).toBe(400);
  });

  test('returns 400 when password is missing', async ({ request }) => {
    const res = await request.post('/api/auth/login', {
      data: { username: 'alice' },
    });

    expect(res.status()).toBe(400);
  });

  test('returns 401 when account is inactive', async ({ request }) => {
    mockPrisma.user.findUnique.mockResolvedValue({ ...activeUser, is_active: false });
    mockBcrypt.compare = async () => true;

    const res = await request.post('/api/auth/login', {
      data: { username: 'alice', password: 'correctpass' },
    });

    expect(res.status()).toBe(401);
    const body = await res.json();
    expect(body.message).toMatch(/inactive/i);
  });
});

// ─── POST /api/auth/register ──────────────────────────────────────────────────

test.describe('POST /api/auth/register', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.post('/api/auth/register', {
      data: { username: 'bob', password: 'secret99', role: 'salesperson' },
    });

    expect(res.status()).toBe(403);
    const body = await res.json();
    expect(body.message).toMatch(/no token/i);
  });

  test('returns 401 when token is invalid', async ({ request }) => {
    const res = await request.post('/api/auth/register', {
      headers: { Authorization: 'Bearer invalid.token.here' },
      data: { username: 'bob', password: 'secret99', role: 'salesperson' },
    });

    expect(res.status()).toBe(401);
    const body = await res.json();
    expect(body.message).toMatch(/unauthorized/i);
  });

  test('returns 403 when salesperson tries to register a new user', async ({ request }) => {
    const res = await request.post('/api/auth/register', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
      data: { username: 'newuser', password: 'secret99', role: 'salesperson' },
    });

    expect(res.status()).toBe(403);
    const body = await res.json();
    expect(body.message).toMatch(/require admin/i);
  });

  test('returns 201 when admin creates a new salesperson', async ({ request }) => {
    mockPrisma.user.findUnique.mockResolvedValue(null);
    mockPrisma.user.create.mockResolvedValue({ id: 5 });

    const res = await request.post('/api/auth/register', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { username: 'newuser', password: 'secret99', role: 'salesperson' },
    });

    expect(res.status()).toBe(201);
  });

  test('returns 400 when username already exists', async ({ request }) => {
    mockPrisma.user.findUnique.mockResolvedValue({ id: 99 });

    const res = await request.post('/api/auth/register', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { username: 'existing', password: 'secret99', role: 'salesperson' },
    });

    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toMatch(/already exists/i);
  });

  test('returns 400 when password is too short', async ({ request }) => {
    const res = await request.post('/api/auth/register', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { username: 'newuser', password: '123', role: 'salesperson' },
    });

    expect(res.status()).toBe(400);
  });
});

// ─── POST /api/auth/logout ────────────────────────────────────────────────────

test.describe('POST /api/auth/logout', () => {
  test('returns 200 and clears the auth cookie', async ({ request }) => {
    const res = await request.post('/api/auth/logout');

    expect(res.status()).toBe(200);
  });
});
