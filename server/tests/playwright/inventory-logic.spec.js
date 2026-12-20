'use strict';

/**
 * Inventory business-logic tests (/api/inventory)
 *
 * Complements inventory.spec.js (auth guards / smoke) with assertions on the
 * computed values and the data written for each shift type.
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');
const { SHIFTS, ALL_SHIFTS, bearer, rate, recorder } = require('../helpers/fixtures');

const { test, ctx, makeAdminToken, makeSalespersonToken } = setupSuite();

const MILK = { id: 1, name: 'Toned Milk 500ml', type: 'Toned', unit: 'pkt', category: { id: 1, name: 'Milk', display_order: 1 } };
const CURD = { id: 2, name: 'Curd', type: null, unit: 'kg', category: null };

test.beforeEach(() => {
  const p = ctx.mockPrisma;
  p.rateSheet.findMany.mockResolvedValue([rate(1, '50', '40')]);
  p.shift.findMany.mockResolvedValue(ALL_SHIFTS);
  p.shift.findFirst.mockResolvedValue(null);
  p.user.findUnique.mockResolvedValue({ id: 2, shift: SHIFTS.morning });
  p.user.findMany.mockResolvedValue([]);
  p.product.findMany.mockResolvedValue([MILK]);
  p.dailyInventory.findMany.mockResolvedValue([]);
  p.dailyInventory.groupBy.mockResolvedValue([]);
  p.shiftLock.findUnique.mockResolvedValue(null);
  p.shiftLock.findMany.mockResolvedValue([]);
  p.inventoryLock.findUnique.mockResolvedValue(null);
});

// ─── GET /api/inventory/daily/:date ──────────────────────────────────────────

test.describe('GET /api/inventory/daily/:date — computed values', () => {
  const get = (request, token = makeSalespersonToken()) =>
    request.get('/api/inventory/daily/2025-01-01', { headers: bearer(token) });



  test('only returns products that have a rate for the date', async ({ request }) => {
    ctx.mockPrisma.product.findMany.mockResolvedValue([MILK, CURD]);
    const res = await get(request);
    const body = await res.json();
    expect(body.map((r) => r.product_id)).toEqual([1]);
  });




  test('midday shift: opening stays null when the previous shift has no users', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ id: 2, shift: SHIFTS.midday });
    ctx.mockPrisma.shift.findFirst.mockResolvedValue(SHIFTS.morning);
    ctx.mockPrisma.shiftLock.findUnique.mockResolvedValue({ is_locked: true });
    ctx.mockPrisma.user.findMany.mockResolvedValue([]);

    const [row] = await (await get(request)).json();
    expect(row.opening_stock).toBeNull();
  });

  test('midday shift: previous shift missing from DB leaves opening null', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ id: 2, shift: SHIFTS.midday });
    ctx.mockPrisma.shift.findFirst.mockResolvedValue(null);
    const [row] = await (await get(request)).json();
    expect(row.opening_stock).toBeNull();
  });

  test('previous shift locked with null night_stock sum yields opening 0', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ id: 2, shift: SHIFTS.midday });
    ctx.mockPrisma.shift.findFirst.mockResolvedValue(SHIFTS.morning);
    ctx.mockPrisma.shiftLock.findUnique.mockResolvedValue({ is_locked: true });
    ctx.mockPrisma.user.findMany.mockResolvedValue([{ id: 10 }]);
    ctx.mockPrisma.dailyInventory.groupBy.mockResolvedValue([{ product_id: 1, _sum: { night_stock: null } }]);
    const [row] = await (await get(request)).json();
    expect(row.opening_stock).toBe(0);
  });


});

// ─── POST /api/inventory/daily ────────────────────────────────────────────────

test.describe('POST /api/inventory/daily — persistence rules', () => {
  let txUpserts;
  let shiftLockUpserts;
  let nextDayUpserts;
  let auditCalls;
  let txOptions;

  test.beforeEach(() => {
    const p = ctx.mockPrisma;
    txUpserts = recorder(async (args) => ({ id: 1, ...args.create }));
    shiftLockUpserts = recorder(async () => ({ id: 9 }));
    nextDayUpserts = recorder(async () => ({}));
    auditCalls = recorder();
    txOptions = [];
    // Every requested product exists; other reads of the product table keep the shared MILK fixture.
    p.product.findMany.mockImplementation(async ({ where } = {}) => (where?.id?.in ? where.id.in.filter((id) => id <= 3).map((id) => ({ id })) : [MILK]));

    p.$transaction.mockImplementation(async (cb, opts) => {
      txOptions.push(opts);
      return cb({ dailyInventory: { upsert: txUpserts }, shiftLock: { upsert: shiftLockUpserts } });
    });
    p.dailyInventory.upsert.mockImplementation(nextDayUpserts);
    p.auditLog.create.mockImplementation(auditCalls);
  });

  const post = (request, data, token = makeSalespersonToken()) =>
    request.post('/api/inventory/daily', { headers: bearer(token), data });


  test('passes the 30s transaction timeout to Prisma', async ({ request }) => {
    await post(request, { date: '2025-01-01', items: [{ product_id: 1, stock_received: 1 }] });
    expect(txOptions[0]).toEqual({ timeout: 30000 });
  });












  test('finalizing a non-first shift is allowed when the previous shift row is missing from the DB', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ id: 2, shift: SHIFTS.midday });
    ctx.mockPrisma.shift.findFirst.mockResolvedValue(null);
    const res = await post(request, { date: '2025-01-01', finalize: true, items: [{ product_id: 1 }] });
    expect(res.status()).toBe(200);
  });











  test('database failures surface as a generic 500', async ({ request }) => {
    ctx.mockPrisma.$transaction.mockRejectedValue(new Error('connection reset'));
    const res = await post(request, { date: '2025-01-01', items: [{ product_id: 1 }] });
    expect(res.status()).toBe(500);
    const body = await res.json();
    expect(body.message).toBe('Internal Server Error');
    expect(body.stack).toBeUndefined();
  });
});

// ─── GET /api/inventory/daily/:date/aggregate ─────────────────────────────────

test.describe('GET /api/inventory/daily/:date/aggregate — shift chain', () => {
  // u10 → Morning, u20 → Midday, u30 → Evening
  const USERS = [
    { id: 10, username: 'morning_user', shift_id: 1 },
    { id: 20, username: 'midday_user', shift_id: 2 },
    { id: 30, username: 'evening_user', shift_id: 3 },
  ];
  const ROWS = {
    10: [{ product_id: 1, created_by: 10, stock_5am: '20', night_stock: '8' }],
    20: [{ product_id: 1, created_by: 20, stock_12pm: '6', stock_3pm: '4', route_return: '2', night_stock: '3' }],
    30: [{ product_id: 1, created_by: 30, stock_3pm: '5', night_stock: '2' }],
  };
  let rowQueries;

  test.beforeEach(() => {
    const p = ctx.mockPrisma;
    rowQueries = recorder();
    p.product.findMany.mockResolvedValue([MILK, CURD]);
    p.dailyInventory.groupBy.mockResolvedValue([{ product_id: 1, _max: { opening_stock: '5' } }]);
    p.user.findMany.mockImplementation(async ({ where }) => {
      let users = USERS.filter((u) => where.shift_id.in.includes(u.shift_id));
      if (where.id) users = users.filter((u) => u.id === where.id);
      return users;
    });
    p.dailyInventory.findMany.mockImplementation(async ({ where }) => {
      rowQueries.calls.push([where]);
      return where.created_by.in.flatMap((id) => ROWS[id] || []);
    });
  });

  const lock = (shift_id, extra = {}) => ({
    shift_id, is_locked: true, locked_at: new Date('2025-01-01T08:00:00Z'), locker: { username: `locker${shift_id}` }, ...extra,
  });

  const get = (request, qs = '') =>
    request.get(`/api/inventory/daily/2025-01-01/aggregate${qs}`, { headers: bearer(makeAdminToken()) });


  // Known gap (see audit): total_intake only sums each shift's own stock column, so the midday 3PM stock
  // (intake_3pm) is left out. opening + total_intake + route_return should equal sold + closing stock
  // (5 + 35 + 2 = 42 = 40 sold + 2 left), but the endpoint returns 31 instead of 35. /range/aggregate gets this right.



  test('a shift with no users is treated as pass-through', async ({ request }) => {
    ctx.mockPrisma.user.findMany.mockImplementation(async ({ where }) =>
      USERS.filter((u) => u.shift_id !== 2 && where.shift_id.in.includes(u.shift_id)));
    ctx.mockPrisma.shiftLock.findMany.mockResolvedValue([lock(1), lock(3)]);

    const milk = (await (await get(request)).json()).products[0];
    // Midday has no users: Evening opening = Morning night stock carried through (8)
    expect(milk.shifts[1].opening).toBe(8);
    expect(milk.shifts[1].sold_qty).toBe(8);
    expect(milk.shifts[2].opening).toBe(8);
    expect(milk.shifts[2].sold_qty).toBe(11);
  });



});

// ─── GET /api/inventory/daily/:date/shifts-summary ────────────────────────────

test.describe('GET /api/inventory/daily/:date/shifts-summary', () => {

  test('null night-stock sums yield an opening of 0', async ({ request }) => {
    const p = ctx.mockPrisma;
    p.dailyInventory.groupBy.mockImplementation(async ({ where }) =>
      where.is_system_row ? [] : [{ product_id: 1, _sum: { night_stock: null } }]);
    p.user.findMany.mockResolvedValue([{ id: 10, username: 'u' }]);
    const body = await (await request.get('/api/inventory/daily/2025-01-01/shifts-summary', { headers: bearer(makeAdminToken()) })).json();
    expect(body.Midday.items[0].opening_stock).toBe(0);
  });
});

// ─── GET /api/inventory/range/aggregate ───────────────────────────────────────

test.describe('GET /api/inventory/range/aggregate — validation and maths', () => {
  const get = (request, qs) =>
    request.get(`/api/inventory/range/aggregate${qs}`, { headers: bearer(makeAdminToken()) });




});
