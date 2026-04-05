'use strict';

/**
 * Inventory Lock API Tests
 * Suite: Inventory Lock Routes (/api/inventory/lock)
 *
 * Covers: GET/POST/DELETE /api/inventory/lock/:date,
 *         GET /api/inventory/lock/shift-lock/:date,
 *         POST/DELETE /api/inventory/lock/shift-lock/:date/:shiftId
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');

const { test, ctx, makeAdminToken, makeSalespersonToken } = setupSuite();

const mockTx = {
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
  auditLog: { create: async () => ({}) },
};

test.beforeEach(() => {
  ctx.mockPrisma.inventoryLock.findUnique.mockResolvedValue(null);
  ctx.mockPrisma.inventoryLock.upsert.mockResolvedValue({ id: 1, is_locked: true, locked_by: null });
  ctx.mockPrisma.shiftLock.findMany.mockResolvedValue([]);
  ctx.mockPrisma.shiftLock.upsert.mockResolvedValue({ id: 1, is_locked: true });
  ctx.mockPrisma.dailyInventory.findMany.mockResolvedValue([]);
  ctx.mockPrisma.dailyInventory.groupBy.mockResolvedValue([]);
  ctx.mockPrisma.dailyInventory.updateMany.mockResolvedValue({ count: 0 });
  ctx.mockPrisma.shift.findFirst.mockResolvedValue(null);
  ctx.mockPrisma.shift.findMany.mockResolvedValue([]);
  ctx.mockPrisma.user.findMany.mockResolvedValue([]);
  ctx.mockPrisma.$transaction.mockImplementation(async (cb) => cb(mockTx));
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
    ctx.mockPrisma.$transaction.mockImplementation(async (cb) => {
      const tx = {
        ...mockTx,
        inventoryLock: { upsert: async () => ({ id: 1, is_locked: false, locked_by: 1 }) },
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
    ctx.mockPrisma.shiftLock.findMany.mockResolvedValue([]);

    const res = await request.get('/api/inventory/lock/shift-lock/2025-01-01', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
  });

  test('returns 400 for an invalid date format', async ({ request }) => {
    const res = await request.get('/api/inventory/lock/shift-lock/not-a-date', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(400);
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
    ctx.mockPrisma.shiftLock.upsert.mockResolvedValue({ id: 1, is_locked: true });

    const res = await request.post('/api/inventory/lock/shift-lock/2025-01-01/1', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
  });

  test('returns 400 for a non-numeric shift ID', async ({ request }) => {
    const res = await request.post('/api/inventory/lock/shift-lock/2025-01-01/abc', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(400);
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
    ctx.mockPrisma.shiftLock.upsert.mockResolvedValue({ id: 1, is_locked: false });

    const res = await request.delete('/api/inventory/lock/shift-lock/2025-01-01/1', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
  });

  test('returns 400 for a non-numeric shift ID', async ({ request }) => {
    const res = await request.delete('/api/inventory/lock/shift-lock/2025-01-01/abc', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(400);
  });
});
