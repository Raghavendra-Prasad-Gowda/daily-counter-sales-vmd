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
  test('Morning shift sees opening stock from the system row, only rated products, no route return', async ({ request }) => {
    const res = await request.get(`/api/inventory/daily/${D}`, { headers: auth(MORNING) });
    expect(res.status()).toBe(200);
    const rows = await res.json();

    expect(rows.map((r) => r.product_id)).toEqual([1, 2]); // product 3 has no rate
    const milk = rows[0];
    expect(milk.opening_stock).toBe(10);
    expect(milk.shift_field).toBe('stock_5am');
    expect(milk.has_route_return).toBe(false);
    expect(milk.is_last_shift).toBe(false);
    expect(milk.selling_price).toBe(50);
    expect(milk.stock_received).toBe('');
  });

  test('Midday opening stock is null until the Morning shift is finalized, then equals its night stock', async ({ request }) => {
    await save(request, MORNING, [{ product_id: 1, stock_received: 20, night_stock: 5 }]);

    let rows = await (await request.get(`/api/inventory/daily/${D}`, { headers: auth(MIDDAY) })).json();
    expect(rows[0].opening_stock).toBeNull();
    expect(rows[0].shift_field).toBe('stock_12pm');
    expect(rows[0].has_route_return).toBe(true);

    await save(request, MORNING, [{ product_id: 1, stock_received: 20, night_stock: 5 }], true);
    rows = await (await request.get(`/api/inventory/daily/${D}`, { headers: auth(MIDDAY) })).json();
    expect(rows[0].opening_stock).toBe(5);
  });

  test('returns the saved quantities and computed totals for the user', async ({ request }) => {
    await save(request, MORNING, [{ product_id: 1, stock_received: 20, night_stock: 5 }]);
    const rows = await (await request.get(`/api/inventory/daily/${D}`, { headers: auth(MORNING) })).json();
    const milk = rows.find((r) => r.product_id === 1);
    expect(milk.stock_received).toBe(20);
    expect(milk.night_stock).toBe(5);
    expect(milk.total_stock).toBe(30); // opening 10 + received 20
    expect(milk.remaining).toBe(25);
    expect(milk.total_cost).toBe(25 * 50);
  });

  test('Evening shift is flagged as last shift and has no route return', async ({ request }) => {
    const rows = await (await request.get(`/api/inventory/daily/${D}`, { headers: auth(EVENING) })).json();
    expect(rows[0].is_last_shift).toBe(true);
    expect(rows[0].has_route_return).toBe(false);
    expect(rows[0].shift_field).toBe('stock_3pm');
  });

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

  test('Midday can save (not finalize) before Morning is finalized', async ({ request }) => {
    const res = await save(request, MIDDAY, [{ product_id: 1, stock_received: 8, night_stock: 6 }]);
    expect(res.status()).toBe(200);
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

  test('rejects an empty item list, bad date and missing body fields with 400', async ({ request }) => {
    expect((await save(request, MORNING, [])).status()).toBe(400);
    expect((await save(request, MORNING, [{ product_id: 1 }], false, '03-04-2026')).status()).toBe(400);
    const noDate = await request.post('/api/inventory/daily', { headers: auth(MORNING), data: { items: [{ product_id: 1 }] } });
    expect(noDate.status()).toBe(400);
    const badId = await save(request, MORNING, [{ product_id: 'abc' }]);
    expect(badId.status()).toBe(400);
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

  test('aggregate: per-shift opening chain, sold quantities, sales and profit', async ({ request }) => {
    await runFullDay(request);
    const res = await request.get(`/api/inventory/daily/${D}/aggregate`, { headers: adminAuth() });
    expect(res.status()).toBe(200);
    const body = await res.json();

    expect(body.shifts.map((s) => s.shift_name)).toEqual(['Morning', 'Midday', 'Evening']);
    expect(body.shifts.every((s) => s.is_finalized)).toBe(true);
    expect(body.shifts[0].finalized_by).toBe('morning_user');

    const milk = body.products.find((p) => p.product_id === 1);
    expect(milk.day_opening).toBe(10);
    expect(milk.shifts.map((s) => s.opening)).toEqual([10, 5, 6]);
    expect(milk.shifts.map((s) => s.sold_qty)).toEqual([25, 10, 7]);
    expect(milk.shifts[1]).toMatchObject({ intake: 8, intake_3pm: 2, route_return: 1 });
    expect(milk.total_intake).toBe(20 + 8 + 2 + 4); // includes Midday's 3 PM intake
    expect(milk.day_opening + milk.total_intake + milk.total_route_return - milk.final_night_stock).toBe(42); // received − left = sold
    expect(milk.total_sold).toBe(42);
    expect(milk.total_sales).toBe(42 * 50);
    expect(milk.total_profit).toBe(42 * 10);
    expect(milk.final_night_stock).toBe(3);
    expect(milk.category).toBe('Milk');

    expect(body.products.find((p) => p.product_id === 3)).toBeUndefined();
  });

  test('aggregate: unfinalized shifts leave downstream openings and totals pending (null)', async ({ request }) => {
    await save(request, MORNING, [{ product_id: 1, stock_received: 20, night_stock: 5 }]); // not finalized
    const body = await (await request.get(`/api/inventory/daily/${D}/aggregate`, { headers: adminAuth() })).json();
    const milk = body.products.find((p) => p.product_id === 1);
    expect(milk.shifts[1].opening).toBeNull();
    expect(milk.total_sold).toBeNull();
    expect(milk.total_profit).toBeNull();
    expect(body.shifts[0].is_finalized).toBe(false);
  });

  test('aggregate: userId filter restricts display rows but keeps the opening chain intact', async ({ request }) => {
    await runFullDay(request);
    const body = await (await request.get(`/api/inventory/daily/${D}/aggregate?userId=${MIDDAY}`, { headers: adminAuth() })).json();
    const milk = body.products.find((p) => p.product_id === 1);
    expect(milk.shifts[0].intake).toBe(0); // morning user filtered out of display
    expect(milk.shifts[1].intake).toBe(8);
    expect(milk.shifts[1].opening).toBe(5); // chain still uses the real morning night stock
    expect(body.shifts[1].user_names).toEqual(['midday_user']);
  });

  test('aggregate: invalid date returns 400; salesperson returns 403', async ({ request }) => {
    expect((await request.get('/api/inventory/daily/nope/aggregate', { headers: adminAuth() })).status()).toBe(400);
    expect((await request.get(`/api/inventory/daily/${D}/aggregate`, { headers: auth(MORNING) })).status()).toBe(403);
  });

  test('shifts-summary: per-shift items with lock info', async ({ request }) => {
    await runFullDay(request);
    const res = await request.get(`/api/inventory/daily/${D}/shifts-summary`, { headers: adminAuth() });
    expect(res.status()).toBe(200);
    const body = await res.json();

    expect(Object.keys(body)).toEqual(['Morning', 'Midday', 'Evening']);
    expect(body.Midday).toMatchObject({ is_locked: true, locked_by_username: 'midday_user', has_route_return: true, users: ['midday_user'] });
    expect(body.Evening.has_route_return).toBe(false);

    const midday = body.Midday.items.find((i) => i.product_id === 1);
    expect(midday).toMatchObject({ opening_stock: 5, stock_received: 8, stock_3pm: 2, route_return: 1, night_stock: 6, total_stock: 16, sold_qty: 10, total_sales: 500 });
    expect(body.Morning.items.find((i) => i.product_id === 1).opening_stock).toBe(10);
    expect(body.Morning.items.find((i) => i.product_id === 3)).toBeUndefined();
  });

  test('shifts-summary: invalid date returns 400 (not 500)', async ({ request }) => {
    const res = await request.get('/api/inventory/daily/not-a-date/shifts-summary', { headers: adminAuth() });
    expect(res.status()).toBe(400);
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

  test('range aggregate: userId filter narrows to one salesperson', async ({ request }) => {
    await runFullDay(request);
    const res = await request.get(`/api/inventory/range/aggregate?startDate=${D}&endDate=${D}&userId=${EVENING}`, { headers: adminAuth() });
    const milk = (await res.json()).products.find((p) => p.product_id === 1);
    expect(milk.total_sold).toBe(7);
  });

  test('range aggregate: validates parameters', async ({ request }) => {
    const get = (qs, headers = adminAuth()) => request.get(`/api/inventory/range/aggregate${qs}`, { headers });
    expect((await get('')).status()).toBe(400);
    expect((await get(`?startDate=${D}`)).status()).toBe(400);
    expect((await get(`?startDate=${NEXT}&endDate=${D}`)).status()).toBe(400);
    expect((await get(`?startDate=garbage&endDate=${D}`)).status()).toBe(400);
    expect((await get(`?startDate=${D}&endDate=garbage`)).status()).toBe(400);
    expect((await get(`?startDate=${D}&endDate=${D}`, auth(MORNING))).status()).toBe(403);
  });
});

// ─── Locks: validation ───────────────────────────────────────────────────────

test.describe('lock endpoints reject invalid dates with 400', () => {
  test('GET/POST/DELETE /api/inventory/lock/:date', async ({ request }) => {
    expect((await request.get('/api/inventory/lock/garbage', { headers: auth(MORNING) })).status()).toBe(400);
    expect((await request.post('/api/inventory/lock/garbage', { headers: adminAuth() })).status()).toBe(400);
    expect((await request.delete('/api/inventory/lock/garbage', { headers: adminAuth() })).status()).toBe(400);
  });
});
