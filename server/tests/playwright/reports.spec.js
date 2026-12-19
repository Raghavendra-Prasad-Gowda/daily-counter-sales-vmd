'use strict';

/**
 * Reports API Tests
 * Suite: Report Routes (/api/reports)
 *
 * Covers: GET /api/reports/daily/:date,
 *         GET /api/reports/daily/:fromDate/:toDate,
 *         GET /api/reports/salespersons/:fromDate/:toDate
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');

const { test, ctx, makeAdminToken, makeSalespersonToken } = setupSuite();

test.beforeEach(() => {
  ctx.mockPrisma.shift.findFirst.mockResolvedValue(null);
  ctx.mockPrisma.user.findMany.mockResolvedValue([]);
  ctx.mockPrisma.dailyInventory.findMany.mockResolvedValue([]);
  ctx.mockPrisma.rateSheet.findMany.mockResolvedValue([]);
});

// ─── GET /api/reports/daily/:date ─────────────────────────────────────────────

test.describe('GET /api/reports/daily/:date', () => {


  test('salesperson can access the daily report', async ({ request }) => {
    const res = await request.get('/api/reports/daily/2025-01-01', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(200);
  });

});

// ─── GET /api/reports/daily/:fromDate/:toDate ─────────────────────────────────

test.describe('GET /api/reports/daily/:fromDate/:toDate', () => {





});

// ─── GET /api/reports/salespersons/:fromDate/:toDate ──────────────────────────

test.describe('GET /api/reports/salespersons/:fromDate/:toDate', () => {




});
