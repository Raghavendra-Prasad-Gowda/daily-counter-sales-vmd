'use strict';

/**
 * Inventory Lock API Tests
 * Suite: Inventory Lock Routes (/api/inventory/lock)
 *
 * Covers: GET/POST/DELETE /api/inventory/lock/:date,
 *         GET /api/inventory/lock/shift-lock/:date,
 *         POST/DELETE /api/inventory/lock/shift-lock/:date/:shiftId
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
  mockPrisma.inventoryLock.findUnique.mockResolvedValue(null);
  mockPrisma.inventoryLock.upsert.mockResolvedValue({ id: 1, is_locked: true, locked_by: null });
  mockPrisma.shiftLock.findMany.mockResolvedValue([]);
  mockPrisma.shiftLock.upsert.mockResolvedValue({ id: 1, is_locked: true });
  mockPrisma.dailyInventory.findMany.mockResolvedValue([]);
  mockPrisma.dailyInventory.groupBy.mockResolvedValue([]);
  mockPrisma.dailyInventory.updateMany.mockResolvedValue({ count: 0 });
  mockPrisma.shift.findFirst.mockResolvedValue(null);
  mockPrisma.shift.findMany.mockResolvedValue([]);
  mockPrisma.user.findMany.mockResolvedValue([]);

  // Default $transaction executes callback with a mock tx object
  mockPrisma.$transaction.mockImplementation(async (cb) => {
    const tx = {
      inventoryLock: { upsert: async () => ({ id: 1, is_locked: true, locked_by: null, locked_at: new Date() }) },
      dailyInventory: {
        updateMany: async () => ({ count: 0 }),
        groupBy: async () => [],
        findMany: async () => [],
        upsert: async () => ({}),
      },
      product: { findMany: async () => [] },
      shift: { findFirst: async () => null },
      user: { findMany: async () => [] },
    };
    return cb(tx);
  });
});

// ─── GET /api/inventory/lock/:date ───────────────────────────────────────────

test.describe('GET /api/inventory/lock/:date', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.get('/api/inventory/lock/2025-01-01');
    expect(res.status()).toBe(403);
  });

  test('returns 200 with lock status for an authenticated user', async ({ request }) => {
    const res = await request.get('/api/inventory/lock/2025-01-01', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body).toHaveProperty('is_locked');
  });

  test('salesperson can check the lock status', async ({ request }) => {
    const res = await request.get('/api/inventory/lock/2025-01-01', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(200);
  });
});

// ─── POST /api/inventory/lock/:date ──────────────────────────────────────────

test.describe('POST /api/inventory/lock/:date', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.post('/api/inventory/lock/2025-01-01');
    expect(res.status()).toBe(403);
  });

  test('returns 403 when salesperson tries to lock inventory', async ({ request }) => {
    const res = await request.post('/api/inventory/lock/2025-01-01', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(403);
    const body = await res.json();
    expect(body.message).toMatch(/require admin/i);
  });

  test('returns 200 when admin locks inventory for a date', async ({ request }) => {
    const res = await request.post('/api/inventory/lock/2025-01-01', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
  });
});

// ─── DELETE /api/inventory/lock/:date ────────────────────────────────────────

test.describe('DELETE /api/inventory/lock/:date', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.delete('/api/inventory/lock/2025-01-01');
    expect(res.status()).toBe(403);
  });

  test('returns 403 when salesperson tries to unlock inventory', async ({ request }) => {
    const res = await request.delete('/api/inventory/lock/2025-01-01', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(403);
  });

  test('returns 200 when admin unlocks inventory for a date', async ({ request }) => {
    mockPrisma.$transaction.mockImplementation(async (cb) => {
      const tx = {
        inventoryLock: { upsert: async () => ({ id: 1, is_locked: false, locked_by: 1 }) },
        dailyInventory: {
          updateMany: async () => ({ count: 0 }),
          groupBy: async () => [],
          findMany: async () => [],
          upsert: async () => ({}),
        },
        product: { findMany: async () => [] },
        shift: { findFirst: async () => null },
        user: { findMany: async () => [] },
      };
      return cb(tx);
    });

    const res = await request.delete('/api/inventory/lock/2025-01-01', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
  });
});

// ─── GET /api/inventory/lock/shift-lock/:date ─────────────────────────────────

test.describe('GET /api/inventory/lock/shift-lock/:date', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.get('/api/inventory/lock/shift-lock/2025-01-01');
    expect(res.status()).toBe(403);
  });

  test('returns 200 with shift lock status for an authenticated user', async ({ request }) => {
    mockPrisma.shiftLock.findMany.mockResolvedValue([]);

    const res = await request.get('/api/inventory/lock/shift-lock/2025-01-01', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
  });
});

// ─── POST /api/inventory/lock/shift-lock/:date/:shiftId ──────────────────────

test.describe('POST /api/inventory/lock/shift-lock/:date/:shiftId', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.post('/api/inventory/lock/shift-lock/2025-01-01/1');
    expect(res.status()).toBe(403);
  });

  test('returns 403 when salesperson tries to lock a shift', async ({ request }) => {
    const res = await request.post('/api/inventory/lock/shift-lock/2025-01-01/1', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(403);
  });

  test('returns 200 when admin locks a specific shift', async ({ request }) => {
    mockPrisma.shiftLock.create.mockResolvedValue({ id: 1 });

    const res = await request.post('/api/inventory/lock/shift-lock/2025-01-01/1', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
  });
});

// ─── DELETE /api/inventory/lock/shift-lock/:date/:shiftId ────────────────────

test.describe('DELETE /api/inventory/lock/shift-lock/:date/:shiftId', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.delete('/api/inventory/lock/shift-lock/2025-01-01/1');
    expect(res.status()).toBe(403);
  });

  test('returns 403 when salesperson tries to unlock a shift', async ({ request }) => {
    const res = await request.delete('/api/inventory/lock/shift-lock/2025-01-01/1', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(403);
  });

  test('returns 200 when admin unlocks a specific shift', async ({ request }) => {
    mockPrisma.shiftLock.findMany.mockResolvedValue([{ id: 1 }]);
    mockPrisma.shiftLock.delete.mockResolvedValue({ id: 1 });

    const res = await request.delete('/api/inventory/lock/shift-lock/2025-01-01/1', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
  });
});
