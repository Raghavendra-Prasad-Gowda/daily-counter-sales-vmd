'use strict';

/**
 * Reports — behavioural tests on an in-memory database.
 *
 * Uses the same full-day scenario as inventory-flow.spec.js (2026-04-03):
 *   product 1 (50/40): sold 25 + 10 + 7 = 42   → sales 2100, profit 420
 *   product 2 (30/20): sold 12 +  1 + 1 = 14   → sales  420, profit 140
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');
const { installFakeDb, standardSeed } = require('../helpers/fake-db');

const { test, ctx, makeAdminToken, makeToken } = setupSuite();

const D = '2026-04-03';
const NEXT = '2026-04-04';
const MORNING = 10;
const MIDDAY = 11;
const EVENING = 12;

const auth = (id) => ({ Authorization: `Bearer ${makeToken(id, 'salesperson')}` });
const adminAuth = () => ({ Authorization: `Bearer ${makeAdminToken()}` });

let db;

const save = (request, userId, items, finalize = false, date = D) =>
  request.post('/api/inventory/daily', { headers: auth(userId), data: { date, items, finalize } });

const runFullDay = async (request) => {
  await save(request, MORNING, [
    { product_id: 1, stock_received: 20, night_stock: 5 },
    { product_id: 2, stock_received: 10, night_stock: 2 },
  ], true);
  await save(request, MIDDAY, [
    { product_id: 1, stock_received: 8, stock_3pm_received: 2, route_return: 1, night_stock: 6 },
    { product_id: 2, stock_received: 0, night_stock: 1 },
  ], true);
  await save(request, EVENING, [
    { product_id: 1, stock_received: 4, night_stock: 3 },
    { product_id: 2, stock_received: 0, night_stock: 0 },
  ], true);
};

test.beforeEach(() => {
  db = installFakeDb(ctx.mockPrisma, standardSeed({
    inventory: [
      { id: 901, product_id: 1, date: new Date(D), opening_stock: 10, created_by: 1, is_system_row: true },
      { id: 902, product_id: 2, date: new Date(D), opening_stock: 4, created_by: 1, is_system_row: true },
    ],
  }));
});

// ─── GET /api/reports/daily/:date ────────────────────────────────────────────

test.describe('GET /api/reports/daily/:date', () => {






  test('inactive products are excluded', async ({ request }) => {
    await runFullDay(request);
    db.products.find((p) => p.id === 2).is_active = false;
    const body = await (await request.get(`/api/reports/daily/${D}`, { headers: adminAuth() })).json();
    expect(body.items.map((i) => i.id)).toEqual([1]);
  });

  test('items with no rate are priced at zero', async ({ request }) => {
    await runFullDay(request);
    db.rates.length = 0;
    const body = await (await request.get(`/api/reports/daily/${D}`, { headers: adminAuth() })).json();
    expect(body.totalAmount).toBe(0);
    expect(body.items[0].price).toBe(0);
  });

});

// ─── GET /api/reports/daily/:fromDate/:toDate ────────────────────────────────

test.describe('GET /api/reports/daily/:fromDate/:toDate', () => {
  test('aggregates intake across days; night stock comes from the last day only', async ({ request }) => {
    await runFullDay(request);
    db.inventory.push({
      id: 5000, product_id: 1, date: new Date(NEXT), created_by: EVENING, is_system_row: false,
      stock_5am: 0, stock_12pm: 0, stock_3pm: 10, route_return: 0, night_stock: 4, total_stock: 13, remaining: 9,
    });

    const res = await request.get(`/api/reports/daily/${D}/${NEXT}`, { headers: adminAuth() });
    expect(res.status()).toBe(200);
    const body = await res.json();

    expect(body).toMatchObject({ fromDate: D, toDate: NEXT, days: 2 });
    const milk = body.items.find((i) => i.id === 1);
    expect(milk.stock_5am).toBe(20);
    expect(milk.stock_3pm).toBe(6 + 10);
    expect(milk.night_stock).toBe(4); // only NEXT day's last-shift row
    expect(milk.opening_stock).toBe(10); // opening of the first day
    expect(milk.total_flow).toBe(10 + 20 + 8 + 16 + 1);
    expect(milk.sold_qty).toBe(55 - 4);
  });



});

// ─── GET /api/reports/salespersons/:fromDate/:toDate ─────────────────────────

test.describe('GET /api/reports/salespersons/:fromDate/:toDate', () => {



});
