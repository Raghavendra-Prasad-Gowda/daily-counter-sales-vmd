'use strict';

/**
 * Auth API Tests
 * Suite: Authentication Routes (/api/auth)
 *
 * Covers: POST /api/auth/login, POST /api/auth/register, POST /api/auth/logout
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');

const { test, ctx, makeAdminToken, makeSuperAdminToken, makeSalespersonToken } = setupSuite();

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
    shift: null,
  };

  test('returns 200 with accessToken on valid credentials', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(activeUser);
    ctx.mockBcrypt.compare = async () => true;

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
    ctx.mockPrisma.user.findUnique.mockResolvedValue(null);

    const res = await request.post('/api/auth/login', {
      data: { username: 'ghost', password: 'any' },
    });

    expect(res.status()).toBe(401);
    const body = await res.json();
    expect(body).toHaveProperty('message');
  });

  test('returns 401 when password is wrong', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(activeUser);
    ctx.mockBcrypt.compare = async () => false;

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
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ ...activeUser, is_active: false });
    ctx.mockBcrypt.compare = async () => true;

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
    ctx.mockPrisma.user.findUnique.mockResolvedValue(null);
    ctx.mockPrisma.user.create.mockResolvedValue({ id: 5 });

    const res = await request.post('/api/auth/register', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { username: 'newuser', password: 'secret99', role: 'salesperson' },
    });

    expect(res.status()).toBe(201);
  });

  test('returns 400 when username already exists', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ id: 99 });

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

  test('returns 403 when regular admin tries to create an admin user', async ({ request }) => {
    const res = await request.post('/api/auth/register', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { username: 'newadmin', password: 'secret99', role: 'admin' },
    });

    expect(res.status()).toBe(403);
    const body = await res.json();
    expect(body.message).toMatch(/super admin/i);
  });

  test('returns 201 when super admin creates an admin user', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(null);
    ctx.mockPrisma.user.create.mockResolvedValue({ id: 6 });

    const res = await request.post('/api/auth/register', {
      headers: { Authorization: `Bearer ${makeSuperAdminToken()}` },
      data: { username: 'newadmin', password: 'secret99', role: 'admin' },
    });

    expect(res.status()).toBe(201);
  });
});

// ─── POST /api/auth/logout ────────────────────────────────────────────────────

test.describe('POST /api/auth/logout', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    // logout now requires verifyToken so the session can be audit-logged
    const res = await request.post('/api/auth/logout');
    expect(res.status()).toBe(403);
  });

  test('returns 200 and clears the cookie with a valid token', async ({ request }) => {
    const res = await request.post('/api/auth/logout', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body).toHaveProperty('message');
  });

  test('salesperson can log out with a valid token', async ({ request }) => {
    const res = await request.post('/api/auth/logout', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });
    expect(res.status()).toBe(200);
  });

  test('returns 401 when token is expired or invalid', async ({ request }) => {
    const res = await request.post('/api/auth/logout', {
      headers: { Authorization: 'Bearer invalid.token.here' },
    });
    expect(res.status()).toBe(401);
  });
});
