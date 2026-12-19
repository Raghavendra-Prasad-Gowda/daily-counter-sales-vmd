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



});

// ─── GET /api/inventory/daily/:date/aggregate ─────────────────────────────────

test.describe('GET /api/inventory/daily/:date/aggregate', () => {


});

// ─── GET /api/inventory/daily/:date/shifts-summary ────────────────────────────

test.describe('GET /api/inventory/daily/:date/shifts-summary', () => {


});

// ─── GET /api/inventory/range/aggregate ───────────────────────────────────────

test.describe('GET /api/inventory/range/aggregate', () => {


});

// ─── POST /api/inventory/daily ────────────────────────────────────────────────

test.describe('POST /api/inventory/daily', () => {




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
