'use strict';

/**
 * Inventory API Tests
 * Suite: Daily Inventory Routes (/api/inventory)
 *
 * Covers: GET /api/inventory/daily/:date, GET /api/inventory/daily/:date/aggregate,
 *         GET /api/inventory/daily/:date/shifts-summary,
 *         GET /api/inventory/range/aggregate, POST /api/inventory/daily
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');

const { test, ctx, makeAdminToken, makeSalespersonToken } = setupSuite();

test.beforeEach(() => {
  ctx.mockPrisma.rateSheet.findMany.mockResolvedValue([]);
  ctx.mockPrisma.shift.findMany.mockResolvedValue([]);
  ctx.mockPrisma.shift.findFirst.mockResolvedValue(null);
  ctx.mockPrisma.user.findUnique.mockResolvedValue({ id: 1, shift: null });
  ctx.mockPrisma.user.findMany.mockResolvedValue([]);
  ctx.mockPrisma.product.findMany.mockResolvedValue([]);
  ctx.mockPrisma.dailyInventory.findMany.mockResolvedValue([]);
  ctx.mockPrisma.dailyInventory.groupBy.mockResolvedValue([]);
  ctx.mockPrisma.shiftLock.findUnique.mockResolvedValue(null);
  ctx.mockPrisma.shiftLock.findMany.mockResolvedValue([]);
  ctx.mockPrisma.inventoryLock.findUnique.mockResolvedValue(null);
  ctx.mockPrisma.$transaction.mockResolvedValue([]);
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

  test('returns 400 for an invalid date format', async ({ request }) => {
    const res = await request.get('/api/inventory/daily/not-a-date', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(400);
  });
});

// ─── GET /api/inventory/daily/:date/aggregate ─────────────────────────────────

test.describe('GET /api/inventory/daily/:date/aggregate', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.get('/api/inventory/daily/2025-01-01/aggregate');
    expect(res.status()).toBe(403);
  });

  test('returns 200 for an authenticated admin', async ({ request }) => {
    const res = await request.get('/api/inventory/daily/2025-01-01/aggregate', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });
    expect(res.status()).toBe(200);
  });

  test('returns 403 when salesperson tries to access aggregate view', async ({ request }) => {
    // aggregate exposes purchase_price and profit — salesperson must be blocked
    const res = await request.get('/api/inventory/daily/2025-01-01/aggregate', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });
    expect(res.status()).toBe(403);
    const body = await res.json();
    expect(body.message).toMatch(/require admin/i);
  });
});

// ─── GET /api/inventory/daily/:date/shifts-summary ────────────────────────────

test.describe('GET /api/inventory/daily/:date/shifts-summary', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.get('/api/inventory/daily/2025-01-01/shifts-summary');
    expect(res.status()).toBe(403);
  });

  test('returns 200 for an authenticated admin', async ({ request }) => {
    const res = await request.get('/api/inventory/daily/2025-01-01/shifts-summary', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });
    expect(res.status()).toBe(200);
  });

  test('returns 403 when salesperson tries to access shifts summary', async ({ request }) => {
    // shifts-summary exposes all salespersons' stock movements
    const res = await request.get('/api/inventory/daily/2025-01-01/shifts-summary', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });
    expect(res.status()).toBe(403);
    const body = await res.json();
    expect(body.message).toMatch(/require admin/i);
  });
});

// ─── GET /api/inventory/range/aggregate ───────────────────────────────────────

test.describe('GET /api/inventory/range/aggregate', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.get('/api/inventory/range/aggregate?from=2025-01-01&to=2025-01-31');
    expect(res.status()).toBe(403);
  });

  test('returns 200 for an authenticated admin with a valid date range', async ({ request }) => {
    const res = await request.get(
      '/api/inventory/range/aggregate?startDate=2025-01-01&endDate=2025-01-31',
      { headers: { Authorization: `Bearer ${makeAdminToken()}` } }
    );
    expect(res.status()).toBe(200);
  });

  test('returns 403 when salesperson tries to access range aggregate', async ({ request }) => {
    // range aggregate exposes purchase_price and multi-day profit — salesperson blocked
    const res = await request.get(
      '/api/inventory/range/aggregate?startDate=2025-01-01&endDate=2025-01-31',
      { headers: { Authorization: `Bearer ${makeSalespersonToken()}` } }
    );
    expect(res.status()).toBe(403);
    const body = await res.json();
    expect(body.message).toMatch(/require admin/i);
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
      data: { items: [{ product_id: 1 }] },
    });

    expect(res.status()).toBe(400);
  });

  test('returns 400 when items array is empty', async ({ request }) => {
    const res = await request.post('/api/inventory/daily', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { date: '2025-01-01', items: [] },
    });

    expect(res.status()).toBe(400);
  });

  test('returns 400 when date format is invalid', async ({ request }) => {
    const res = await request.post('/api/inventory/daily', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { date: 'not-a-date', items: [{ product_id: 1 }] },
    });

    expect(res.status()).toBe(400);
  });

  test('salesperson can upsert inventory entries', async ({ request }) => {
    ctx.mockPrisma.inventoryLock.findUnique.mockResolvedValue(null);
    ctx.mockPrisma.$transaction.mockResolvedValue([]);

    const res = await request.post('/api/inventory/daily', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
      data: { date: '2025-01-01', items: [{ product_id: 1, stock_received: 10 }] },
    });

    expect(res.status()).not.toBe(403);
  });

  test('returns 403 when salesperson shift is locked', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({
      id: 2,
      shift: { id: 1, display_order: 1, is_last_shift: false },
    });
    ctx.mockPrisma.shiftLock.findUnique.mockResolvedValue({ is_locked: true });

    const res = await request.post('/api/inventory/daily', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
      data: { date: '2025-01-01', items: [{ product_id: 1, stock_received: 10 }] },
    });

    expect(res.status()).toBe(403);
    const body = await res.json();
    expect(body.message).toMatch(/locked/i);
  });
});
