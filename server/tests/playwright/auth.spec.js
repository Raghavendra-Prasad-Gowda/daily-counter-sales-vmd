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






});

// ─── POST /api/auth/register ──────────────────────────────────────────────────

test.describe('POST /api/auth/register', () => {







});

// ─── POST /api/auth/logout ────────────────────────────────────────────────────

test.describe('POST /api/auth/logout', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    // logout now requires verifyToken so the session can be audit-logged
    const res = await request.post('/api/auth/logout');
    expect(res.status()).toBe(403);
  });



});
