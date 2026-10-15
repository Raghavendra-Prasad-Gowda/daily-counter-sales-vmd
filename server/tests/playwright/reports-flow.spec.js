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
  test('admin sees totals, purchase price and profit; night stock counts only the last shift', async ({ request }) => {
    await runFullDay(request);
    const res = await request.get(`/api/reports/daily/${D}`, { headers: adminAuth() });
    expect(res.status()).toBe(200);
    const body = await res.json();

    expect(body.date).toBe(D);
    expect(body.totalAmount).toBe(2520);
    expect(body.totalProfit).toBe(560);
    expect(body.topProduct).toBe('Toned Milk 500ml');

    const milk = body.items.find((i) => i.id === 1);
    expect(milk).toMatchObject({
      stock_5am: 20, stock_12pm: 8, stock_3pm: 6, route_return: 1,
      night_stock: 3, opening_stock: 10, total_flow: 45, sold_qty: 42,
      price: 50, total_sales: 2100, purchase_price: 40, total_profit: 420,
      category: 'Milk', unit: 'pkt',
    });
    const curd = body.items.find((i) => i.id === 2);
    expect(curd).toMatchObject({ sold_qty: 14, total_sales: 420, total_profit: 140 });
  });

  test('items are ordered by category then product display order', async ({ request }) => {
    await runFullDay(request);
    const body = await (await request.get(`/api/reports/daily/${D}`, { headers: adminAuth() })).json();
    expect(body.items.map((i) => i.id)).toEqual([1, 2]);
  });

  test('salesperson sees only their own data and never purchase price or profit', async ({ request }) => {
    await runFullDay(request);
    const res = await request.get(`/api/reports/daily/${D}?userId=${EVENING}`, { headers: auth(MORNING) });
    expect(res.status()).toBe(200);
    const body = await res.json();

    expect(body).not.toHaveProperty('totalProfit');
    const milk = body.items.find((i) => i.id === 1);
    expect(milk).not.toHaveProperty('purchase_price');
    expect(milk).not.toHaveProperty('total_profit');
    // morning user's own rows only; the userId query param must be ignored
    expect(milk).toMatchObject({ stock_5am: 20, stock_12pm: 0, night_stock: 5, sold_qty: 25, total_sales: 1250 });
  });

  test('admin can filter to one salesperson with ?userId=', async ({ request }) => {
    await runFullDay(request);
    const body = await (await request.get(`/api/reports/daily/${D}?userId=${MIDDAY}`, { headers: adminAuth() })).json();
    const milk = body.items.find((i) => i.id === 1);
    expect(milk.stock_5am).toBe(0);
    expect(milk.stock_12pm).toBe(8);
    expect(milk.night_stock).toBe(6); // filtered view uses that user's own night stock
  });

  test('a non-numeric ?userId= is ignored (treated as no filter)', async ({ request }) => {
    await runFullDay(request);
    const body = await (await request.get(`/api/reports/daily/${D}?userId=abc`, { headers: adminAuth() })).json();
    expect(body.items.find((i) => i.id === 1).sold_qty).toBe(42);
  });

  test('returns empty items, zero total and null topProduct when there is no data', async ({ request }) => {
    const body = await (await request.get('/api/reports/daily/2025-01-01', { headers: adminAuth() })).json();
    expect(body.items).toEqual([]);
    expect(body.totalAmount).toBe(0);
    expect(body.topProduct).toBeNull();
  });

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

  test('rejects malformed and non-calendar dates with 400', async ({ request }) => {
    for (const bad of ['03-04-2026', 'abc', '2026-13-01', '2026-02-31']) {
      const res = await request.get(`/api/reports/daily/${bad}`, { headers: adminAuth() });
      expect(res.status(), bad).toBe(400);
    }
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

  test('a single-day range equals the daily report', async ({ request }) => {
    await runFullDay(request);
    const range = await (await request.get(`/api/reports/daily/${D}/${D}`, { headers: adminAuth() })).json();
    const daily = await (await request.get(`/api/reports/daily/${D}`, { headers: adminAuth() })).json();
    expect(range.items).toEqual(daily.items);
    expect(range.days).toBe(1);
  });

  test('salesperson range report hides purchase price and profit', async ({ request }) => {
    await runFullDay(request);
    const body = await (await request.get(`/api/reports/daily/${D}/${NEXT}`, { headers: auth(MIDDAY) })).json();
    expect(body).not.toHaveProperty('totalProfit');
    expect(body.items.every((i) => !('purchase_price' in i) && !('total_profit' in i))).toBe(true);
  });

  test('validates the range', async ({ request }) => {
    const get = (a, b) => request.get(`/api/reports/daily/${a}/${b}`, { headers: adminAuth() });

    expect((await get(NEXT, D)).status()).toBe(400);            // inverted
    expect((await get('abc', D)).status()).toBe(400);           // bad from
    expect((await get(D, '2026-02-31')).status()).toBe(400);    // bad to
    expect((await get('2025-01-01', '2026-01-02')).status()).toBe(400); // 367 days
    expect((await get('2025-01-01', '2026-01-01')).status()).toBe(200); // 366 days is allowed
  });
});

// ─── GET /api/reports/salespersons/:fromDate/:toDate ─────────────────────────

test.describe('GET /api/reports/salespersons/:fromDate/:toDate', () => {
  test('per-salesperson sales, profit, shift and grand totals', async ({ request }) => {
    await runFullDay(request);
    const res = await request.get(`/api/reports/salespersons/${D}/${D}`, { headers: adminAuth() });
    expect(res.status()).toBe(200);
    const body = await res.json();

    expect(body.salespersons.map((s) => s.username)).toEqual(['evening_user', 'midday_user', 'morning_user']);
    const byName = Object.fromEntries(body.salespersons.map((s) => [s.username, s]));

    expect(byName.morning_user).toMatchObject({ shift: 'Morning', totalSales: 1610 });
    expect(byName.midday_user).toMatchObject({ shift: 'Midday', totalSales: 530 });
    expect(byName.evening_user).toMatchObject({ shift: 'Evening', totalSales: 380 });
    expect(byName.morning_user.products.find((p) => p.productName === 'Toned')).toMatchObject({
      sold_qty: 25, price: 50, total_sales: 1250, total_profit: 250,
    });
    expect(body.grandTotalSales).toBe(2520);
    expect(body.grandTotalProfit).toBe(560);
  });

  test('omits products a salesperson did not sell', async ({ request }) => {
    await save(request, MORNING, [
      { product_id: 1, stock_received: 20, night_stock: 5 },
      { product_id: 2, stock_received: 0, night_stock: 4 }, // opening 4, night 4 → sold 0
    ]);
    const body = await (await request.get(`/api/reports/salespersons/${D}/${D}`, { headers: adminAuth() })).json();
    expect(body.salespersons[0].products.map((p) => p.productName)).toEqual(['Toned']);
  });

  test('returns empty lists when nothing was sold', async ({ request }) => {
    const body = await (await request.get('/api/reports/salespersons/2025-01-01/2025-01-02', { headers: adminAuth() })).json();
    expect(body).toMatchObject({ salespersons: [], grandTotalSales: 0, grandTotalProfit: 0, days: 2 });
  });

  test('validates the range and enforces admin-only', async ({ request }) => {
    const get = (a, b, headers = adminAuth()) => request.get(`/api/reports/salespersons/${a}/${b}`, { headers });
    expect((await get(NEXT, D)).status()).toBe(400);
    expect((await get('x', D)).status()).toBe(400);
    expect((await get('2025-01-01', '2026-06-01')).status()).toBe(400);
    expect((await get(D, D, auth(MORNING))).status()).toBe(403);
  });
});
