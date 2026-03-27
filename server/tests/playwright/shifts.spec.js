'use strict';

/**
 * Shifts API Tests
 * Suite: Shift Routes (/api/shifts)
 *
 * Covers: GET /api/shifts
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');

const { test, ctx, makeAdminToken, makeSalespersonToken } = setupSuite();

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
    ctx.mockPrisma.shift.findMany.mockResolvedValue(shifts);

    const res = await request.get('/api/shifts', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual(shifts);
  });

  test('salesperson can access shifts', async ({ request }) => {
    ctx.mockPrisma.shift.findMany.mockResolvedValue([]);

    const res = await request.get('/api/shifts', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(200);
  });

  test('token passed via cookie is accepted', async ({ request }) => {
    ctx.mockPrisma.shift.findMany.mockResolvedValue([]);
    const token = makeAdminToken();

    const res = await request.get('/api/shifts', {
      headers: { Cookie: `token=${token}` },
    });

    expect(res.status()).toBe(200);
  });
});
