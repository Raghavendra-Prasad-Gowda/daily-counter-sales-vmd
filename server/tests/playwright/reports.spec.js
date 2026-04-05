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

  test('returns 400 when fromDate is after toDate', async ({ request }) => {
    const res = await request.get('/api/reports/daily/2025-01-31/2025-01-01', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toMatch(/before or equal/i);
  });

  test('returns 400 when date range exceeds 366 days', async ({ request }) => {
    const res = await request.get('/api/reports/daily/2020-01-01/2021-12-31', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toMatch(/366 days/i);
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

  test('returns 403 when salesperson tries to access salesperson report', async ({ request }) => {
    // salesperson report exposes all users' profit — admin only
    const res = await request.get('/api/reports/salespersons/2025-01-01/2025-01-31', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(403);
    const body = await res.json();
    expect(body.message).toMatch(/require admin/i);
  });

  test('returns 400 when fromDate is after toDate', async ({ request }) => {
    const res = await request.get('/api/reports/salespersons/2025-01-31/2025-01-01', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toMatch(/before or equal/i);
  });

  test('returns 400 when date range exceeds 366 days', async ({ request }) => {
    const res = await request.get('/api/reports/salespersons/2020-01-01/2021-12-31', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toMatch(/366 days/i);
  });
});
