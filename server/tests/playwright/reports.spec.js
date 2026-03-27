'use strict';

/**
 * Reports API Tests
 * Suite: Report Routes (/api/reports)
 *
 * Covers: GET /api/reports/daily/:date,
 *         GET /api/reports/daily/:fromDate/:toDate,
 *         GET /api/reports/salespersons/:fromDate/:toDate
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
  mockPrisma.shift.findFirst.mockResolvedValue(null);
  mockPrisma.user.findMany.mockResolvedValue([]);
  mockPrisma.dailyInventory.findMany.mockResolvedValue([]);
  mockPrisma.rateSheet.findMany.mockResolvedValue([]);
});

// ─── GET /api/reports/daily/:date ─────────────────────────────────────────────

test.describe('GET /api/reports/daily/:date', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.get('/api/reports/daily/2025-01-01');
    expect(res.status()).toBe(403);
  });

  test('returns 200 for an authenticated admin', async ({ request }) => {
    const res = await request.get('/api/reports/daily/2025-01-01', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
  });

  test('salesperson can access the daily report', async ({ request }) => {
    const res = await request.get('/api/reports/daily/2025-01-01', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(200);
  });

  test('returns 400 for an invalid date format', async ({ request }) => {
    const res = await request.get('/api/reports/daily/not-a-date', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(400);
  });
});

// ─── GET /api/reports/daily/:fromDate/:toDate ─────────────────────────────────

test.describe('GET /api/reports/daily/:fromDate/:toDate', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.get('/api/reports/daily/2025-01-01/2025-01-07');
    expect(res.status()).toBe(403);
  });

  test('returns 200 for admin with a valid date range', async ({ request }) => {
    const res = await request.get('/api/reports/daily/2025-01-01/2025-01-07', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
  });

  test('returns 400 for an invalid fromDate format', async ({ request }) => {
    const res = await request.get('/api/reports/daily/bad-date/2025-01-07', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(400);
  });

  test('returns 400 for an invalid toDate format', async ({ request }) => {
    const res = await request.get('/api/reports/daily/2025-01-01/bad-date', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(400);
  });
});

// ─── GET /api/reports/salespersons/:fromDate/:toDate ──────────────────────────

test.describe('GET /api/reports/salespersons/:fromDate/:toDate', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.get('/api/reports/salespersons/2025-01-01/2025-01-31');
    expect(res.status()).toBe(403);
  });

  test('returns 200 for an authenticated admin', async ({ request }) => {
    const res = await request.get('/api/reports/salespersons/2025-01-01/2025-01-31', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
  });

  test('salesperson can access the salesperson report', async ({ request }) => {
    const res = await request.get('/api/reports/salespersons/2025-01-01/2025-01-31', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(200);
  });
});
