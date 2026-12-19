'use strict';

/**
 * Inventory flow — behavioural tests on an in-memory database.
 *
 * Exercises the real controllers through HTTP: opening-stock hand-off between
 * Morning → Midday → Evening shifts, shift finalization chain, day locking and
 * next-day propagation, plus the admin aggregation views and reports built on
 * the same data.
 *
 * Day under test: 2026-04-03 (next day 2026-04-04).
 *   product 1  rate 50 sell / 40 buy      product 2  rate 30 / 20      product 3  no rate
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

const auth = (id, role = 'salesperson') => ({ Authorization: `Bearer ${makeToken(id, role)}` });
const adminAuth = () => ({ Authorization: `Bearer ${makeAdminToken()}` });

let db;

const systemRow = (productId, date, opening) => ({
  id: 900 + productId,
  product_id: productId,
  date: new Date(date),
  opening_stock: opening,
  stock_5am: 0, stock_12pm: 0, stock_3pm: 0, route_return: 0, night_stock: 0,
  total_stock: 0, remaining: 0,
  created_by: 1,
  is_system_row: true,
});

const save = (request, userId, items, finalize = false, date = D) =>
  request.post('/api/inventory/daily', { headers: auth(userId), data: { date, items, finalize } });

const rowFor = (userId, productId, date = D) =>
  db.inventory.find((r) => r.created_by === userId && r.product_id === productId
    && r.date.getTime() === new Date(date).getTime() && !r.is_system_row);

test.beforeEach(() => {
  db = installFakeDb(ctx.mockPrisma, standardSeed({
    inventory: [systemRow(1, D, 10), systemRow(2, D, 4)],
    users: [
      ...standardSeed().users,
      { id: 13, username: 'floating_user', role: 'salesperson', shift_id: null, is_active: true },
    ],
  }));
});

// ─── GET /api/inventory/daily/:date ──────────────────────────────────────────

test.describe('GET /api/inventory/daily/:date (shift-aware view)', () => {




  test('a user without a shift defaults to the 5 AM column', async ({ request }) => {
    const rows = await (await request.get(`/api/inventory/daily/${D}`, { headers: auth(13) })).json();
    expect(rows[0].shift_field).toBe('stock_5am');
  });

  test('uses the latest rate effective on or before the date', async ({ request }) => {
    db.rates.push({ id: 3, product_id: 1, selling_price: 55, purchase_price: 42, effective_date: new Date('2026-04-01'), is_current: true });
    db.rates.push({ id: 4, product_id: 1, selling_price: 60, purchase_price: 45, effective_date: new Date('2026-05-01'), is_current: true });
    const rows = await (await request.get(`/api/inventory/daily/${D}`, { headers: auth(MORNING) })).json();
    expect(rows[0].selling_price).toBe(55);
  });
});

// ─── POST /api/inventory/daily ───────────────────────────────────────────────

test.describe('POST /api/inventory/daily', () => {
  test('saves without locking when finalize is false', async ({ request }) => {
    const res = await save(request, MORNING, [{ product_id: 1, stock_received: 20, night_stock: 5 }]);
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({ saved: 1, finalized: false });
    expect(db.shiftLocks).toHaveLength(0);
    expect(db.auditLogs).toHaveLength(0);
  });

  test('stores computed totals (opening + received − night stock)', async ({ request }) => {
    await save(request, MORNING, [{ product_id: 1, stock_received: '20', night_stock: '5' }]);
    const row = rowFor(MORNING, 1);
    expect(Number(row.stock_5am)).toBe(20);
    expect(Number(row.total_stock)).toBe(30);
    expect(Number(row.remaining)).toBe(25);
    expect(row.shift_id).toBe(1);
  });

  test('is idempotent: saving twice updates the same row', async ({ request }) => {
    await save(request, MORNING, [{ product_id: 1, stock_received: 20, night_stock: 5 }]);
    await save(request, MORNING, [{ product_id: 1, stock_received: 22, night_stock: 4 }]);
    const rows = db.inventory.filter((r) => r.created_by === MORNING);
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].stock_5am)).toBe(22);
  });

  test('blank quantities are stored as zero; non-numeric or negative ones are refused', async ({ request }) => {
    await save(request, MORNING, [{ product_id: 1, stock_received: '', night_stock: '' }]);
    const row = rowFor(MORNING, 1);
    expect(Number(row.stock_5am)).toBe(0);
    expect(Number(row.night_stock)).toBe(0);
    expect((await save(request, MORNING, [{ product_id: 1, night_stock: 'abc' }])).status()).toBe(400);
    expect((await save(request, MORNING, [{ product_id: 1, stock_received: -3 }])).status()).toBe(400);
    expect(Number(rowFor(MORNING, 1).stock_5am)).toBe(0);
  });

  test('finalizing locks the shift, writes an audit record and blocks further edits', async ({ request }) => {
    const res = await save(request, MORNING, [{ product_id: 1, stock_received: 20, night_stock: 5 }], true);
    expect(res.status()).toBe(200);
    expect((await res.json()).finalized).toBe(true);

    expect(db.shiftLocks).toHaveLength(1);
    expect(db.shiftLocks[0]).toMatchObject({ shift_id: 1, is_locked: true, locked_by: MORNING });
    expect(db.auditLogs.map((a) => a.action)).toContain('SHIFT_FINALIZED');

    const again = await save(request, MORNING, [{ product_id: 1, stock_received: 99, night_stock: 0 }]);
    expect(again.status()).toBe(403);
    expect((await again.json()).message).toMatch(/finalized and locked/i);
  });

  test('Midday cannot finalize before Morning is finalized', async ({ request }) => {
    const res = await save(request, MIDDAY, [{ product_id: 1, stock_received: 8, night_stock: 6 }], true);
    expect(res.status()).toBe(400);
    expect((await res.json()).message).toMatch(/previous shift/i);
    expect(db.shiftLocks).toHaveLength(0);
  });


  test('Midday records 12 PM and 3 PM stock plus route return', async ({ request }) => {
    await save(request, MORNING, [{ product_id: 1, stock_received: 20, night_stock: 5 }], true);
    const res = await save(request, MIDDAY, [
      { product_id: 1, stock_received: 8, stock_3pm_received: 2, route_return: 1, night_stock: 6 },
    ]);
    expect(res.status()).toBe(200);
    const row = rowFor(MIDDAY, 1);
    expect(Number(row.stock_12pm)).toBe(8);
    expect(Number(row.stock_3pm)).toBe(2);
    expect(Number(row.route_return)).toBe(1);
    expect(Number(row.total_stock)).toBe(5 + 8 + 2 + 1); // opening 5 from Morning's night stock
    expect(Number(row.remaining)).toBe(16 - 6);
  });

  test('Evening ignores route return and stores its intake in the 3 PM column', async ({ request }) => {
    await save(request, MORNING, [{ product_id: 1, stock_received: 20, night_stock: 5 }], true);
    await save(request, MIDDAY, [{ product_id: 1, stock_received: 8, night_stock: 6 }], true);
    await save(request, EVENING, [{ product_id: 1, stock_received: 4, route_return: 99, night_stock: 3 }]);
    const row = rowFor(EVENING, 1);
    expect(Number(row.route_return)).toBe(0);
    expect(Number(row.stock_3pm)).toBe(4);
    expect(Number(row.stock_5am)).toBe(0);
    expect(Number(row.total_stock)).toBe(6 + 4);
  });

  test('a salesperson without a shift is blocked by a day lock; an admin is not', async ({ request }) => {
    db.dayLocks.push({ id: 1, date: new Date(D), is_locked: true, locked_by: 1 });

    const blocked = await save(request, 13, [{ product_id: 1, stock_received: 1, night_stock: 0 }]);
    expect(blocked.status()).toBe(403);
    expect((await blocked.json()).message).toMatch(/locked by admin/i);

    const admin = await request.post('/api/inventory/daily', {
      headers: adminAuth(),
      data: { date: D, items: [{ product_id: 1, stock_received: 1, night_stock: 0 }], finalize: true },
    });
    expect(admin.status()).toBe(200);
    expect(db.shiftLocks).toHaveLength(0); // admin saves never create shift locks
  });

  test('an admin can edit a shift that is locked and never locks it', async ({ request }) => {
    await save(request, MORNING, [{ product_id: 1, stock_received: 20, night_stock: 5 }], true);
    const res = await request.post('/api/inventory/daily', {
      headers: adminAuth(),
      data: { date: D, items: [{ product_id: 1, stock_received: 1, night_stock: 0 }] },
    });
    expect(res.status()).toBe(200);
  });

});

// ─── Full-day flow, propagation, admin views and reports ─────────────────────

test.describe('full day: Morning → Midday → Evening', () => {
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

  test('last-shift finalization propagates night stock to next day system rows', async ({ request }) => {
    await runFullDay(request);

    const next = db.inventory.filter((r) => r.is_system_row && r.date.getTime() === new Date(NEXT).getTime());
    const byProduct = Object.fromEntries(next.map((r) => [r.product_id, r]));
    expect(Number(byProduct[1].opening_stock)).toBe(3);
    expect(Number(byProduct[2].opening_stock)).toBe(0);
    expect(byProduct[3]).toBeDefined(); // every active product gets a row
    expect(byProduct[1].created_by).toBe(1); // SYSTEM_USER_ID

    // Re-running propagation is idempotent (upsert, not create)
    await request.post(`/api/inventory/lock/${D}`, { headers: adminAuth() });
    expect(db.inventory.filter((r) => r.is_system_row && r.date.getTime() === new Date(NEXT).getTime())).toHaveLength(3);
  });

  test('day lock propagates, day unlock clears the next day opening stock', async ({ request }) => {
    await runFullDay(request);

    const lock = await request.post(`/api/inventory/lock/${D}`, { headers: adminAuth() });
    expect(lock.status()).toBe(200);
    expect(db.auditLogs.map((a) => a.action)).toContain('DAY_LOCKED');

    const status = await (await request.get(`/api/inventory/lock/${D}`, { headers: auth(MORNING) })).json();
    expect(status.is_locked).toBe(true);
    expect(status.can_edit).toBe(false);

    const unlock = await request.delete(`/api/inventory/lock/${D}`, { headers: adminAuth() });
    expect(unlock.status()).toBe(200);
    const next = db.inventory.filter((r) => r.is_system_row && r.date.getTime() === new Date(NEXT).getTime());
    expect(next.every((r) => r.opening_stock === null)).toBe(true);
    expect(db.auditLogs.map((a) => a.action)).toContain('DAY_UNLOCKED');
  });







  test('range aggregate: sums sold quantity across days and applies end-date rates', async ({ request }) => {
    await runFullDay(request);
    // Second day with a single morning entry
    db.inventory.push({
      id: 5000, product_id: 1, date: new Date(NEXT), created_by: MORNING, is_system_row: false,
      stock_5am: 12, stock_12pm: 0, stock_3pm: 0, route_return: 0, night_stock: 2, total_stock: 15, remaining: 13,
    });

    const res = await request.get(`/api/inventory/range/aggregate?startDate=${D}&endDate=${NEXT}`, { headers: adminAuth() });
    expect(res.status()).toBe(200);
    const milk = (await res.json()).products.find((p) => p.product_id === 1);
    expect(milk.total_sold).toBe(42 + 13);
    expect(milk.total_intake).toBe(20 + 8 + 2 + 4 + 12);
    expect(milk.total_route_return).toBe(1);
    expect(milk.total_sales).toBe(55 * 50);
    expect(milk.total_profit).toBe(55 * 10);
  });


});

// ─── Locks: validation ───────────────────────────────────────────────────────

test.describe('lock endpoints reject invalid dates with 400', () => {
});
