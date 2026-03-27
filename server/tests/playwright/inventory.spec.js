'use strict';

/**
 * Inventory API Tests
 * Suite: Daily Inventory Routes (/api/inventory)
 *
 * Covers: GET /api/inventory/daily/:date, GET /api/inventory/daily/:date/aggregate,
 *         GET /api/inventory/daily/:date/shifts-summary,
 *         GET /api/inventory/range/aggregate, POST /api/inventory/daily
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
  mockPrisma.rateSheet.findMany.mockResolvedValue([]);
  mockPrisma.shift.findMany.mockResolvedValue([]);
  mockPrisma.shift.findFirst.mockResolvedValue(null);
  mockPrisma.user.findUnique.mockResolvedValue({ id: 1, shift: null });
  mockPrisma.user.findMany.mockResolvedValue([]);
  mockPrisma.product.findMany.mockResolvedValue([]);
  mockPrisma.dailyInventory.findMany.mockResolvedValue([]);
  mockPrisma.dailyInventory.groupBy.mockResolvedValue([]);
  mockPrisma.shiftLock.findUnique.mockResolvedValue(null);
  mockPrisma.shiftLock.findMany.mockResolvedValue([]);
  mockPrisma.inventoryLock.findUnique.mockResolvedValue(null);
  mockPrisma.$transaction.mockResolvedValue([]);
});

// ─── GET /api/inventory/daily/:date ──────────────────────────────────────────

test.describe('GET /api/inventory/daily/:date', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.get('/api/inventory/daily/2025-01-01');
    expect(res.status()).toBe(403);
  });

  test('returns 200 for an authenticated admin', async ({ request }) => {
    const res = await request.get('/api/inventory/daily/2025-01-01', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
  });

  test('salesperson can access their daily inventory', async ({ request }) => {
    const res = await request.get('/api/inventory/daily/2025-01-01', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(200);
  });
});

// ─── GET /api/inventory/daily/:date/aggregate ─────────────────────────────────

test.describe('GET /api/inventory/daily/:date/aggregate', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.get('/api/inventory/daily/2025-01-01/aggregate');
    expect(res.status()).toBe(403);
  });

  test('returns 200 for an authenticated user', async ({ request }) => {
    const res = await request.get('/api/inventory/daily/2025-01-01/aggregate', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
  });
});

// ─── GET /api/inventory/daily/:date/shifts-summary ────────────────────────────

test.describe('GET /api/inventory/daily/:date/shifts-summary', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.get('/api/inventory/daily/2025-01-01/shifts-summary');
    expect(res.status()).toBe(403);
  });

  test('returns 200 for an authenticated user', async ({ request }) => {
    const res = await request.get('/api/inventory/daily/2025-01-01/shifts-summary', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
  });
});

// ─── GET /api/inventory/range/aggregate ───────────────────────────────────────

test.describe('GET /api/inventory/range/aggregate', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.get('/api/inventory/range/aggregate?from=2025-01-01&to=2025-01-31');
    expect(res.status()).toBe(403);
  });

  test('returns 200 for an authenticated user with a valid date range', async ({ request }) => {
    const res = await request.get(
      '/api/inventory/range/aggregate?startDate=2025-01-01&endDate=2025-01-31',
      { headers: { Authorization: `Bearer ${makeAdminToken()}` } }
    );

    expect(res.status()).toBe(200);
  });
});

// ─── POST /api/inventory/daily ────────────────────────────────────────────────

test.describe('POST /api/inventory/daily', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.post('/api/inventory/daily', {
      data: { date: '2025-01-01', items: [] },
    });
    expect(res.status()).toBe(403);
  });

  test('returns 400 when date is missing', async ({ request }) => {
    const res = await request.post('/api/inventory/daily', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { items: [] },
    });

    expect(res.status()).toBe(400);
  });

  test('salesperson can upsert inventory entries', async ({ request }) => {
    mockPrisma.inventoryLock.findUnique.mockResolvedValue(null);
    mockPrisma.$transaction.mockResolvedValue([]);

    const res = await request.post('/api/inventory/daily', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
      data: { date: '2025-01-01', items: [], shift_id: 1 },
    });

    expect(res.status()).not.toBe(403);
  });
});
