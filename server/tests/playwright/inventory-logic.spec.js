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

  test('only reads the caller\'s own non-system rows', async ({ request }) => {
    const finder = recorder(async () => []);
    ctx.mockPrisma.dailyInventory.findMany.mockImplementation(finder);
    await get(request);
    expect(finder.calls[0][0].where).toMatchObject({ created_by: 2, is_system_row: false });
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


  test('user without a shift defaults to the 5AM column and system-row opening', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(null);
    ctx.mockPrisma.dailyInventory.groupBy.mockResolvedValue([{ product_id: 1, _max: { opening_stock: null } }]);
    const [row] = await (await get(request)).json();
    expect(row.shift_field).toBe('stock_5am');
    expect(row.opening_stock).toBeNull();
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

  test('morning save maps stock_received → stock_5am and computes totals from opening stock', async ({ request }) => {
    ctx.mockPrisma.dailyInventory.groupBy.mockResolvedValue([{ product_id: 1, _max: { opening_stock: '5' } }]);

    const res = await post(request, {
      date: '2025-01-01',
      items: [{ product_id: 1, stock_received: 10, night_stock: 3, route_return: 99, stock_3pm_received: 99 }],
    });

    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({ saved: 1, finalized: false });

    const [{ create, update, where }] = txUpserts.calls[0];
    expect(where.product_id_date_created_by_is_system_row).toMatchObject({ product_id: 1, created_by: 2, is_system_row: false });
    // Morning shift cannot record route returns or 3PM stock — client values are ignored
    expect(create).toMatchObject({
      stock_5am: 10, stock_12pm: 0, stock_3pm: 0, route_return: 0,
      night_stock: 3, total_stock: 15, remaining: 12, shift_id: 1, is_system_row: false,
    });
    expect(update).toMatchObject({ stock_5am: 10, total_stock: 15, remaining: 12 });
    expect(shiftLockUpserts.calls).toHaveLength(0);
    expect(auditCalls.calls).toHaveLength(0);
  });

  test('passes the 30s transaction timeout to Prisma', async ({ request }) => {
    await post(request, { date: '2025-01-01', items: [{ product_id: 1, stock_received: 1 }] });
    expect(txOptions[0]).toEqual({ timeout: 30000 });
  });

  test('accepts numeric strings, blank strings and string product ids', async ({ request }) => {
    const res = await post(request, {
      date: '2025-01-01',
      items: [{ product_id: '1', stock_received: '7.5', night_stock: '' }],
    });
    expect(res.status()).toBe(200);
    const [{ create }] = txUpserts.calls[0];
    expect(create).toMatchObject({ product_id: 1, stock_5am: 7.5, night_stock: 0, remaining: 7.5 });
  });

  test('treats missing and blank quantities as zero', async ({ request }) => {
    await post(request, { date: '2025-01-01', items: [{ product_id: 1, stock_received: '', night_stock: '  ' }] });
    const [{ create }] = txUpserts.calls[0];
    expect(create).toMatchObject({ stock_5am: 0, night_stock: 0, total_stock: 0, remaining: 0 });
  });

  test('refuses negative, non-numeric and oversized quantities with 400 and writes nothing', async ({ request }) => {
    for (const bad of [-1, '-5', 'abc', '1e3', '12abc', Number.NaN, 10000000, '10000000']) {
      for (const field of ['stock_received', 'stock_3pm_received', 'route_return', 'night_stock']) {
        const res = await post(request, { date: '2025-01-01', items: [{ product_id: 1, [field]: bad }] });
        expect(res.status(), `${field}=${bad}`).toBe(400);
      }
    }
    expect(txUpserts.calls).toHaveLength(0);
  });


  test('an unknown product is a 400 naming it, not a foreign-key error', async ({ request }) => {
    const res = await post(request, { date: '2025-01-01', items: [{ product_id: 1, stock_received: 1 }, { product_id: 999, stock_received: 1 }] });
    expect(res.status()).toBe(400);
    expect((await res.json()).message).toBe('Unknown product: 999');
    expect(txUpserts.calls).toHaveLength(0);
  });

  test('saves every item in the payload', async ({ request }) => {
    const res = await post(request, {
      date: '2025-01-01',
      items: [{ product_id: 1, stock_received: 1 }, { product_id: 2, stock_received: 2 }, { product_id: 3 }],
    });
    expect((await res.json()).saved).toBe(3);
    expect(txUpserts.calls).toHaveLength(3);
  });

  test('midday save records 12PM + 3PM + route returns', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ id: 2, shift: SHIFTS.midday });
    ctx.mockPrisma.shift.findFirst.mockResolvedValue(SHIFTS.morning);
    ctx.mockPrisma.shiftLock.findUnique.mockResolvedValue({ is_locked: true });
    ctx.mockPrisma.user.findMany.mockResolvedValue([{ id: 10 }]);
    ctx.mockPrisma.dailyInventory.groupBy.mockResolvedValue([{ product_id: 1, _sum: { night_stock: '4' } }]);

    // shiftLock.findUnique returns locked for *every* call, including the own-shift check;
    // use an implementation so the own shift is open but the previous shift is locked.
    ctx.mockPrisma.shiftLock.findUnique.mockImplementation(async ({ where }) =>
      where.date_shift_id.shift_id === 1 ? { is_locked: true } : null);

    const res = await post(request, {
      date: '2025-01-01',
      items: [{ product_id: 1, stock_received: 6, stock_3pm_received: 2, route_return: 1, night_stock: 1 }],
    });

    expect(res.status()).toBe(200);
    const [{ create }] = txUpserts.calls[0];
    expect(create).toMatchObject({
      stock_5am: 0, stock_12pm: 6, stock_3pm: 2, route_return: 1,
      night_stock: 1, total_stock: 13, remaining: 12, shift_id: 2,
    });
  });

  test('evening save writes the stock_3pm column and ignores route returns', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ id: 2, shift: SHIFTS.evening });
    const res = await post(request, {
      date: '2025-01-01',
      items: [{ product_id: 1, stock_received: 5, route_return: 50, night_stock: 2 }],
    });
    expect(res.status()).toBe(200);
    const [{ create }] = txUpserts.calls[0];
    expect(create).toMatchObject({ stock_3pm: 5, stock_5am: 0, stock_12pm: 0, route_return: 0, remaining: 3 });
  });

  test('finalize locks the shift atomically and writes an audit record', async ({ request }) => {
    const res = await post(request, {
      date: '2025-01-01',
      finalize: true,
      items: [{ product_id: 1, stock_received: 10 }],
    });

    expect(await res.json()).toEqual({ saved: 1, finalized: true });
    expect(shiftLockUpserts.calls).toHaveLength(1);
    const [{ create, update }] = shiftLockUpserts.calls[0];
    expect(create).toMatchObject({ shift_id: 1, is_locked: true, locked_by: 2 });
    expect(update).toMatchObject({ is_locked: true, locked_by: 2 });

    expect(auditCalls.calls).toHaveLength(1);
    const { data } = auditCalls.calls[0][0];
    expect(data).toMatchObject({ action: 'SHIFT_FINALIZED', table_name: 'shift_locks', user_id: 2, record_id: 1 });
    expect(JSON.parse(data.new_values)).toMatchObject({ date: '2025-01-01', shift_name: 'Morning', is_last_shift: false, products_saved: 1 });
    // A non-last shift never propagates to the next day
    expect(nextDayUpserts.calls).toHaveLength(0);
  });

  test('midday finalize is rejected with 400 when the morning shift is not finalized', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ id: 2, shift: SHIFTS.midday });
    ctx.mockPrisma.shift.findFirst.mockResolvedValue(SHIFTS.morning);
    ctx.mockPrisma.shiftLock.findUnique.mockResolvedValue(null);

    const res = await post(request, { date: '2025-01-01', finalize: true, items: [{ product_id: 1 }] });
    expect(res.status()).toBe(400);
    expect((await res.json()).message).toMatch(/previous shift must be finalized/i);
    expect(txUpserts.calls).toHaveLength(0);
  });

  test('midday finalize succeeds when the morning shift is finalized', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ id: 2, shift: SHIFTS.midday });
    ctx.mockPrisma.shift.findFirst.mockResolvedValue(SHIFTS.morning);
    ctx.mockPrisma.shiftLock.findUnique.mockImplementation(async ({ where }) =>
      where.date_shift_id.shift_id === 1 ? { is_locked: true } : null);

    const res = await post(request, { date: '2025-01-01', finalize: true, items: [{ product_id: 1, stock_received: 1 }] });
    expect(res.status()).toBe(200);
    expect(shiftLockUpserts.calls[0][0].create).toMatchObject({ shift_id: 2 });
  });

  test('finalizing a non-first shift is allowed when the previous shift row is missing from the DB', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ id: 2, shift: SHIFTS.midday });
    ctx.mockPrisma.shift.findFirst.mockResolvedValue(null);
    const res = await post(request, { date: '2025-01-01', finalize: true, items: [{ product_id: 1 }] });
    expect(res.status()).toBe(200);
  });

  test('non-finalizing midday save does not require the previous shift to be finalized', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ id: 2, shift: SHIFTS.midday });
    ctx.mockPrisma.shift.findFirst.mockResolvedValue(SHIFTS.morning);
    ctx.mockPrisma.shiftLock.findUnique.mockResolvedValue(null);
    const res = await post(request, { date: '2025-01-01', items: [{ product_id: 1, stock_received: 1 }] });
    expect(res.status()).toBe(200);
    expect(shiftLockUpserts.calls).toHaveLength(0);
  });

  test('last-shift finalize propagates night stock to next day system rows', async ({ request }) => {
    const p = ctx.mockPrisma;
    p.user.findUnique.mockResolvedValue({ id: 2, shift: SHIFTS.evening });
    p.shift.findFirst.mockImplementation(async ({ where }) =>
      where.is_last_shift ? SHIFTS.evening : SHIFTS.midday);
    p.shiftLock.findUnique.mockImplementation(async ({ where }) =>
      where.date_shift_id.shift_id === 2 ? { is_locked: true } : null);
    p.user.findMany.mockResolvedValue([{ id: 2 }, { id: 3 }]);
    p.dailyInventory.groupBy.mockImplementation(async ({ _sum }) =>
      _sum ? [{ product_id: 1, _sum: { night_stock: '7.5' } }] : []);
    p.product.findMany.mockResolvedValue([MILK, CURD]);

    const res = await post(request, {
      date: '2025-01-01',
      finalize: true,
      items: [{ product_id: 1, stock_received: 5, night_stock: 7.5 }],
    });

    expect(res.status()).toBe(200);
    expect(nextDayUpserts.calls).toHaveLength(2);

    const byProduct = Object.fromEntries(
      nextDayUpserts.calls.map(([a]) => [a.create.product_id, a]),
    );
    const milk = byProduct[1];
    expect(milk.create).toMatchObject({ opening_stock: 7.5, created_by: 1, is_system_row: true, night_stock: 0 });
    expect(milk.update).toMatchObject({ opening_stock: 7.5 });
    expect(milk.where.product_id_date_created_by_is_system_row).toMatchObject({ created_by: 1, is_system_row: true });
    expect(new Date(milk.create.date).toISOString().slice(0, 10)).toBe('2025-01-02');
    // Product with no night stock rows gets an explicit 0 opening, not null
    expect(byProduct[2].create.opening_stock).toBe(0);

    const audit = JSON.parse(auditCalls.calls[0][0].data.new_values);
    expect(audit.is_last_shift).toBe(true);
  });

  test('last-shift propagation falls back to all rows when no last-shift users exist', async ({ request }) => {
    const p = ctx.mockPrisma;
    p.user.findUnique.mockResolvedValue({ id: 2, shift: SHIFTS.evening });
    p.shift.findFirst.mockImplementation(async ({ where }) =>
      where.is_last_shift ? SHIFTS.evening : null);
    p.user.findMany.mockResolvedValue([]);
    const grouped = recorder(async () => []);
    p.dailyInventory.groupBy.mockImplementation(grouped);
    p.product.findMany.mockResolvedValue([MILK]);

    const res = await post(request, { date: '2025-01-01', finalize: true, items: [{ product_id: 1, night_stock: 1 }] });
    expect(res.status()).toBe(200);
    const propagationQuery = grouped.calls.map(([a]) => a).find((a) => a._sum);
    expect(propagationQuery.where.created_by).toBeUndefined();
  });

  test('last-shift propagation works when no shift is flagged as last', async ({ request }) => {
    const p = ctx.mockPrisma;
    p.user.findUnique.mockResolvedValue({ id: 2, shift: SHIFTS.evening });
    // lastShift lookup returns null, previous-shift lookup returns the midday shift (locked)
    p.shift.findFirst.mockImplementation(async ({ where }) => (where.is_last_shift ? null : SHIFTS.midday));
    p.shiftLock.findUnique.mockImplementation(async ({ where }) =>
      where.date_shift_id.shift_id === 2 ? { is_locked: true } : null);
    p.product.findMany.mockResolvedValue([MILK]);
    const res = await post(request, { date: '2025-01-01', finalize: true, items: [{ product_id: 1 }] });
    expect(res.status()).toBe(200);
    expect(nextDayUpserts.calls).toHaveLength(1);
  });

  test('last-shift finalize is rejected when midday is not finalized (no propagation)', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ id: 2, shift: SHIFTS.evening });
    ctx.mockPrisma.shift.findFirst.mockResolvedValue(SHIFTS.midday);
    const res = await post(request, { date: '2025-01-01', finalize: true, items: [{ product_id: 1 }] });
    expect(res.status()).toBe(400);
    expect(nextDayUpserts.calls).toHaveLength(0);
  });

  test('a salesperson cannot save once their shift is locked', async ({ request }) => {
    ctx.mockPrisma.shiftLock.findUnique.mockResolvedValue({ is_locked: true });
    const res = await post(request, { date: '2025-01-01', items: [{ product_id: 1 }] });
    expect(res.status()).toBe(403);
    expect(txUpserts.calls).toHaveLength(0);
  });

  test('a salesperson without a shift is blocked by a day lock', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ id: 2, shift: null });
    ctx.mockPrisma.inventoryLock.findUnique.mockResolvedValue({ is_locked: true });
    const res = await post(request, { date: '2025-01-01', items: [{ product_id: 1 }] });
    expect(res.status()).toBe(403);
    expect((await res.json()).message).toMatch(/locked by admin/i);
  });

  test('a salesperson without a shift can save when the day is unlocked', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ id: 2, shift: null });
    const res = await post(request, { date: '2025-01-01', items: [{ product_id: 1, stock_received: 3 }] });
    expect(res.status()).toBe(200);
    const [{ create }] = txUpserts.calls[0];
    expect(create.shift_id).toBeNull();
    expect(create.stock_5am).toBe(3);
  });

  test('admins bypass shift/day locks and never lock a shift or write a finalize audit', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ id: 1, shift: SHIFTS.morning });
    ctx.mockPrisma.shiftLock.findUnique.mockResolvedValue({ is_locked: true });
    ctx.mockPrisma.inventoryLock.findUnique.mockResolvedValue({ is_locked: true });

    const res = await post(
      request,
      { date: '2025-01-01', finalize: true, items: [{ product_id: 1, stock_received: 4 }] },
      makeAdminToken(),
    );

    expect(res.status()).toBe(200);
    expect(txUpserts.calls).toHaveLength(1);
    expect(shiftLockUpserts.calls).toHaveLength(0);
    expect(auditCalls.calls).toHaveLength(0);
    expect(nextDayUpserts.calls).toHaveLength(0);
  });

  test('validation: rejects malformed items before touching the database', async ({ request }) => {
    const bad = [
      { date: '2025-01-01', items: [{ product_id: 'abc' }] },
      { date: '2025-01-01', items: [{ product_id: -1 }] },
      { date: '2025-01-01', items: [{ product_id: 1.5 }] },
      { date: '2025-1-1', items: [{ product_id: 1 }] },
      { date: '2025-01-01', finalize: 'yes', items: [{ product_id: 1 }] },
      { date: '2025-01-01', items: [{ product_id: 1, stock_received: true }] },
      { date: '2025-01-01' },
      {},
    ];
    for (const body of bad) {
      const res = await post(request, body);
      expect(res.status(), JSON.stringify(body)).toBe(400);
      expect((await res.json()).message).toBeTruthy();
    }
    expect(txUpserts.calls).toHaveLength(0);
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


  test('uses "Other"/999 for products without a category and falls back to the full name', async ({ request }) => {
    ctx.mockPrisma.product.findMany.mockResolvedValue([CURD]);
    ctx.mockPrisma.rateSheet.findMany.mockResolvedValue([rate(2, '80', '60')]);
    const [curd] = (await (await get(request)).json()).products;
    expect(curd).toMatchObject({ product_name: 'Curd', category: 'Other', category_order: 999, day_opening: null });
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



  test('aggregates intake, returns, sold qty, sales and profit per product', async ({ request }) => {
    const p = ctx.mockPrisma;
    p.product.findMany.mockResolvedValue([MILK, CURD]);
    const grouped = recorder(async () => [{
      product_id: 1,
      _sum: { stock_5am: '10', stock_12pm: '5', stock_3pm: '2.5', route_return: '1', remaining: '12' },
    }]);
    p.dailyInventory.groupBy.mockImplementation(grouped);

    const res = await get(request, '?startDate=2025-01-01&endDate=2025-01-31');
    expect(res.status()).toBe(200);
    const { products } = await res.json();

    expect(products).toHaveLength(1);
    expect(products[0]).toMatchObject({
      product_id: 1, product_name: 'Toned', total_intake: 17.5, total_route_return: 1,
      total_sold: 12, total_sales: 600, total_profit: 120, category: 'Milk',
    });
    const where = grouped.calls[0][0].where;
    expect(where.is_system_row).toBe(false);
    expect(where.created_by).toBeUndefined();
    expect(new Date(where.date.gte).toISOString().slice(0, 10)).toBe('2025-01-01');
    expect(new Date(where.date.lte).toISOString().slice(0, 10)).toBe('2025-01-31');
  });

  test('products with no rows get zeroed totals; ?userId filters by creator', async ({ request }) => {
    const grouped = recorder(async () => []);
    ctx.mockPrisma.dailyInventory.groupBy.mockImplementation(grouped);
    const res = await get(request, '?startDate=2025-01-01&endDate=2025-01-01&userId=20');
    const { products } = await res.json();
    expect(products[0]).toMatchObject({ total_intake: 0, total_sold: 0, total_sales: 0, total_profit: 0 });
    expect(grouped.calls[0][0].where.created_by).toBe(20);
  });
});
