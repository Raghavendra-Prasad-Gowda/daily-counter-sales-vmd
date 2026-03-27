'use strict';

/**
 * Shifts API Tests
 * Suite: Shift Routes (/api/shifts)
 *
 * Covers: GET /api/shifts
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

// ─── GET /api/shifts ──────────────────────────────────────────────────────────

test.describe('GET /api/shifts', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.get('/api/shifts');
    expect(res.status()).toBe(403);
  });

  test('returns 401 when token is invalid', async ({ request }) => {
    const res = await request.get('/api/shifts', {
      headers: { Authorization: 'Bearer bad.token.here' },
    });
    expect(res.status()).toBe(401);
  });

  test('returns 200 with shifts list for an authenticated admin', async ({ request }) => {
    const shifts = [
      { id: 1, name: 'Morning', display_order: 1 },
      { id: 2, name: 'Evening', display_order: 2 },
    ];
    mockPrisma.shift.findMany.mockResolvedValue(shifts);

    const res = await request.get('/api/shifts', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual(shifts);
  });

  test('salesperson can access shifts', async ({ request }) => {
    mockPrisma.shift.findMany.mockResolvedValue([]);

    const res = await request.get('/api/shifts', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(200);
  });

  test('token passed via cookie is accepted', async ({ request }) => {
    mockPrisma.shift.findMany.mockResolvedValue([]);
    const token = makeAdminToken();

    const res = await request.get('/api/shifts', {
      headers: { Cookie: `token=${token}` },
    });

    expect(res.status()).toBe(200);
  });
});
