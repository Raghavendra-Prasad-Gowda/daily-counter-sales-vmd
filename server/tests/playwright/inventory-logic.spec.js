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

  test('morning shift: opening comes from the system row and sold qty is computed', async ({ request }) => {
    ctx.mockPrisma.dailyInventory.groupBy.mockResolvedValue([{ product_id: 1, _max: { opening_stock: '5' } }]);
    ctx.mockPrisma.dailyInventory.findMany.mockResolvedValue([
      { product_id: 1, stock_5am: '10', night_stock: '3' },
    ]);

    const res = await get(request);
    expect(res.status()).toBe(200);
    const [row] = await res.json();

    expect(row).toMatchObject({
      product_id: 1,
      opening_stock: 5,
      stock_received: 10,
      night_stock: 3,
      total_stock: 15,
      remaining: 12,
      selling_price: 50,
      total_cost: 600,
      shift_field: 'stock_5am',
      has_route_return: false,
      is_last_shift: false,
    });
    expect(row.route_return).toBeUndefined();
    expect(row.stock_3pm_received).toBeUndefined();
    expect(row.product).toMatchObject({ id: 1, name: MILK.name, type: 'Toned', unit: 'pkt' });
  });

  test('returns blank inputs and null opening when nothing has been entered yet', async ({ request }) => {
    const res = await get(request);
    const [row] = await res.json();

    expect(row.opening_stock).toBeNull();
    expect(row.stock_received).toBe('');
    expect(row.night_stock).toBe('');
    expect(row.total_stock).toBe(0);
    expect(row.remaining).toBe(0);
  });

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

  test('midday shift: includes 3PM stock + route returns and uses previous shift night stock as opening', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ id: 2, shift: SHIFTS.midday });
    ctx.mockPrisma.shift.findFirst.mockResolvedValue(SHIFTS.morning);
    ctx.mockPrisma.shiftLock.findUnique.mockResolvedValue({ is_locked: true });
    ctx.mockPrisma.user.findMany.mockResolvedValue([{ id: 10 }, { id: 11 }]);
    ctx.mockPrisma.dailyInventory.groupBy.mockResolvedValue([{ product_id: 1, _sum: { night_stock: '4' } }]);
    ctx.mockPrisma.dailyInventory.findMany.mockResolvedValue([
      { product_id: 1, stock_12pm: '6', stock_3pm: '2', route_return: '1', night_stock: '1' },
    ]);

    const [row] = await (await get(request)).json();
    expect(row).toMatchObject({
      opening_stock: 4,
      stock_received: 6,
      stock_3pm_received: 2,
      route_return: 1,
      night_stock: 1,
      total_stock: 13,
      remaining: 12,
      shift_field: 'stock_12pm',
      has_route_return: true,
    });
  });

  test('midday shift: opening stays null until the previous shift is finalized', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ id: 2, shift: SHIFTS.midday });
    ctx.mockPrisma.shift.findFirst.mockResolvedValue(SHIFTS.morning);
    ctx.mockPrisma.shiftLock.findUnique.mockResolvedValue({ is_locked: false });

    const [row] = await (await get(request)).json();
    expect(row.opening_stock).toBeNull();
    expect(row.stock_3pm_received).toBe('');
    expect(row.route_return).toBe('');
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

  test('evening (last) shift: writes stock_3pm column, no route return, flagged as last shift', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ id: 2, shift: SHIFTS.evening });
    ctx.mockPrisma.shift.findFirst.mockResolvedValue(SHIFTS.midday);
    ctx.mockPrisma.shiftLock.findUnique.mockResolvedValue({ is_locked: true });
    ctx.mockPrisma.user.findMany.mockResolvedValue([{ id: 20 }]);
    ctx.mockPrisma.dailyInventory.groupBy.mockResolvedValue([{ product_id: 1, _sum: { night_stock: '3' } }]);
    ctx.mockPrisma.dailyInventory.findMany.mockResolvedValue([
      { product_id: 1, stock_3pm: '5', night_stock: '2' },
    ]);

    const [row] = await (await get(request)).json();
    expect(row).toMatchObject({
      opening_stock: 3,
      stock_received: 5,
      total_stock: 8,
      remaining: 6,
      shift_field: 'stock_3pm',
      has_route_return: false,
      is_last_shift: true,
    });
    expect(row.route_return).toBeUndefined();
    expect(row.stock_3pm_received).toBeUndefined();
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

  test('accepts zero, decimals and numeric strings at the edges', async ({ request }) => {
    for (const ok of [0, '0', 0.5, '2.75', 9999999]) {
      expect((await post(request, { date: '2025-01-01', items: [{ product_id: 1, stock_received: ok }] })).status(), String(ok)).toBe(200);
    }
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

  test('computes per-shift openings, sold quantities and profit when all shifts are finalized', async ({ request }) => {
    ctx.mockPrisma.shiftLock.findMany.mockResolvedValue([lock(1), lock(2), lock(3)]);

    const res = await get(request);
    expect(res.status()).toBe(200);
    const body = await res.json();

    expect(body.shifts.map((s) => s.shift_name)).toEqual(['Morning', 'Midday', 'Evening']);
    expect(body.shifts[0]).toMatchObject({ is_finalized: true, finalized_by: 'locker1', user_names: ['morning_user'], has_route_return: false });
    expect(body.shifts[1]).toMatchObject({ has_route_return: true });

    // Product without a rate (Curd) is excluded
    expect(body.products).toHaveLength(1);
    const milk = body.products[0];
    expect(milk).toMatchObject({
      product_id: 1,
      product_name: 'Toned',
      product_full_name: MILK.name,
      category: 'Milk',
      category_order: 1,
      day_opening: 5,
      total_route_return: 2,
      final_night_stock: 2,
      total_sold: 40,
      selling_price: 50,
      purchase_price: 40,
      total_sales: 2000,
      total_profit: 400,
    });

    const [morning, midday, evening] = milk.shifts;
    expect(morning).toMatchObject({ opening: 5, intake: 20, night_stock: 8, total_flow: 25, sold_qty: 17 });
    expect(midday).toMatchObject({ opening: 8, intake: 6, intake_3pm: 4, route_return: 2, night_stock: 3, total_flow: 20, sold_qty: 17 });
    expect(evening).toMatchObject({ opening: 3, intake: 5, night_stock: 2, total_flow: 8, sold_qty: 6 });
  });

  // Known gap (see audit): total_intake only sums each shift's own stock column, so the midday 3PM stock
  // (intake_3pm) is left out. opening + total_intake + route_return should equal sold + closing stock
  // (5 + 35 + 2 = 42 = 40 sold + 2 left), but the endpoint returns 31 instead of 35. /range/aggregate gets this right.
  test('total_intake includes the midday 3PM stock so received − sold = remaining', async ({ request }) => {
    ctx.mockPrisma.shiftLock.findMany.mockResolvedValue([lock(1), lock(2), lock(3)]);
    const milk = (await (await get(request)).json()).products[0];
    expect(milk.total_intake).toBe(35);
    expect(milk.day_opening + milk.total_intake + milk.total_route_return - milk.total_sold).toBe(milk.final_night_stock);
  });

  test('later shifts report null opening/sold until the previous shift is finalized', async ({ request }) => {
    ctx.mockPrisma.shiftLock.findMany.mockResolvedValue([lock(1)]);

    const milk = (await (await get(request)).json()).products[0];
    expect(milk.shifts[0].sold_qty).toBe(17);
    // Morning is finalized → Midday opening known
    expect(milk.shifts[1].opening).toBe(8);
    expect(milk.shifts[1].sold_qty).toBe(17);
    // Midday not finalized → Evening opening unknown
    expect(milk.shifts[2].opening).toBeNull();
    expect(milk.shifts[2].total_flow).toBeNull();
    expect(milk.shifts[2].sold_qty).toBeNull();
    expect(milk.total_sold).toBeNull();
    expect(milk.total_sales).toBeNull();
    expect(milk.total_profit).toBeNull();
  });

  test('nothing finalized: only the first shift has a known opening', async ({ request }) => {
    const milk = (await (await get(request)).json()).products[0];
    expect(milk.shifts[0].opening).toBe(5);
    expect(milk.shifts[0].is_finalized).toBe(false);
    expect(milk.shifts[1].opening).toBeNull();
    expect(milk.total_sold).toBeNull();
  });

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

  test('?userId filters display data but keeps the opening chain from all users', async ({ request }) => {
    ctx.mockPrisma.shiftLock.findMany.mockResolvedValue([lock(1), lock(2), lock(3)]);

    const body = await (await get(request, '?userId=20')).json();
    const milk = body.products[0];
    expect(body.shifts.map((s) => s.user_names)).toEqual([[], ['midday_user'], []]);
    // Morning has no rows for the filtered user…
    expect(milk.shifts[0].intake).toBe(0);
    // …but Midday opening still comes from the real Morning night stock (8)
    expect(milk.shifts[1]).toMatchObject({ opening: 8, intake: 6, sold_qty: 17 });
    // Evening is chained from Midday's real night stock (3)
    expect(milk.shifts[2].opening).toBe(3);
  });

  test('uses "Other"/999 for products without a category and falls back to the full name', async ({ request }) => {
    ctx.mockPrisma.product.findMany.mockResolvedValue([CURD]);
    ctx.mockPrisma.rateSheet.findMany.mockResolvedValue([rate(2, '80', '60')]);
    const [curd] = (await (await get(request)).json()).products;
    expect(curd).toMatchObject({ product_name: 'Curd', category: 'Other', category_order: 999, day_opening: null });
  });

  test('returns 400 for an invalid date', async ({ request }) => {
    const res = await request.get('/api/inventory/daily/garbage/aggregate', { headers: bearer(makeAdminToken()) });
    expect(res.status()).toBe(400);
  });
});

// ─── GET /api/inventory/daily/:date/shifts-summary ────────────────────────────

test.describe('GET /api/inventory/daily/:date/shifts-summary', () => {
  test('returns a per-shift summary keyed by shift name', async ({ request }) => {
    const p = ctx.mockPrisma;
    const users = { 1: [{ id: 10, username: 'm' }], 2: [{ id: 20, username: 'd' }], 3: [] };
    p.product.findMany.mockResolvedValue([MILK, CURD]);
    p.dailyInventory.groupBy.mockImplementation(async ({ where }) =>
      where.is_system_row
        ? [{ product_id: 1, _max: { opening_stock: '5' } }, { product_id: 2, _max: { opening_stock: null } }]
        : [{ product_id: 1, _sum: { night_stock: '8' } }]);
    p.user.findMany.mockImplementation(async ({ where }) => users[where.shift_id] || []);
    p.dailyInventory.findMany.mockImplementation(async ({ where }) =>
      where.created_by.in.includes(10)
        ? [{ product_id: 1, stock_5am: '20', night_stock: '8' }]
        : [{ product_id: 1, stock_12pm: '6', stock_3pm: '4', route_return: '2', night_stock: '3' }]);
    p.shiftLock.findMany.mockResolvedValue([
      { shift_id: 1, is_locked: true, locked_at: new Date('2025-01-01T08:00:00Z'), locker: { username: 'boss' } },
    ]);

    const res = await request.get('/api/inventory/daily/2025-01-01/shifts-summary', { headers: bearer(makeAdminToken()) });
    expect(res.status()).toBe(200);
    const body = await res.json();

    expect(Object.keys(body)).toEqual(['Morning', 'Midday', 'Evening']);
    expect(body.Morning).toMatchObject({ shift_id: 1, is_locked: true, locked_by_username: 'boss', users: ['m'], has_route_return: false });
    expect(body.Midday).toMatchObject({ is_locked: false, locked_by_username: null, has_route_return: true });
    expect(body.Evening.users).toEqual([]);

    const [morningMilk] = body.Morning.items;
    expect(morningMilk).toMatchObject({
      product_id: 1, product_type: 'Toned', category: 'Milk', opening_stock: 5,
      stock_received: 20, night_stock: 8, total_stock: 25, sold_qty: 17, total_sales: 850, selling_price: 50,
    });
    expect(morningMilk.stock_3pm).toBeUndefined();
    expect(morningMilk.route_return).toBeUndefined();

    const [middayMilk] = body.Midday.items;
    expect(middayMilk).toMatchObject({
      opening_stock: 8, stock_received: 6, stock_3pm: 4, route_return: 2, total_stock: 20, sold_qty: 17,
    });
    // Product without a rate is excluded from every shift
    expect(body.Morning.items.map((i) => i.product_id)).toEqual([1]);
    // No users on evening → zeros
    expect(body.Evening.items[0]).toMatchObject({ stock_received: 0, night_stock: 0 });
  });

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

  test('returns 400 when startDate or endDate is missing', async ({ request }) => {
    expect((await get(request, '?startDate=2025-01-01')).status()).toBe(400);
    expect((await get(request, '?endDate=2025-01-01')).status()).toBe(400);
    expect((await get(request, '')).status()).toBe(400);
  });

  test('returns 400 when startDate is after endDate', async ({ request }) => {
    const res = await get(request, '?startDate=2025-02-01&endDate=2025-01-01');
    expect(res.status()).toBe(400);
    expect((await res.json()).message).toMatch(/before or equal/i);
  });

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
