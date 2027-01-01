'use strict';

/**
 * Inventory edge cases a shared live database cannot be put into: a shift with no users, a previous shift
 * missing from the database, and null night-stock sums. Day flows and computed values are live tests
 * in automation-api (inventory*.spec.ts).
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');
const { SHIFTS, ALL_SHIFTS, bearer, rate } = require('../helpers/fixtures');

const { test, ctx, makeAdminToken, makeSalespersonToken } = setupSuite();

const MILK = { id: 1, name: 'Toned Milk 500ml', type: 'Toned', unit: 'pkt', category: { id: 1, name: 'Milk', display_order: 1 } };
const CURD = { id: 2, name: 'Curd', type: null, unit: 'kg', category: null };

test.beforeEach(() => {
  const p = ctx.mockPrisma;
  p.rateSheet.findMany.mockResolvedValue([rate(1, '50', '40')]);
  p.shift.findMany.mockResolvedValue(ALL_SHIFTS);
  p.shift.findFirst.mockResolvedValue(null);
  p.user.findUnique.mockResolvedValue({ id: 2, shift: SHIFTS.midday });
  p.user.findMany.mockResolvedValue([]);
  p.product.findMany.mockResolvedValue([MILK]);
  p.dailyInventory.findMany.mockResolvedValue([]);
  p.dailyInventory.groupBy.mockResolvedValue([]);
  p.shiftLock.findUnique.mockResolvedValue(null);
  p.shiftLock.findMany.mockResolvedValue([]);
  p.inventoryLock.findUnique.mockResolvedValue(null);
});

test.describe('GET /api/inventory/daily/:date — midday opening stock', () => {
  const opening = async (request) =>
    (await (await request.get('/api/inventory/daily/2025-01-01', { headers: bearer(makeSalespersonToken()) })).json())[0].opening_stock;

  test('stays null when the previous shift has no users', async ({ request }) => {
    ctx.mockPrisma.shift.findFirst.mockResolvedValue(SHIFTS.morning);
    ctx.mockPrisma.shiftLock.findUnique.mockResolvedValue({ is_locked: true });
    expect(await opening(request)).toBeNull();
  });

  test('stays null when the previous shift is missing from the database', async ({ request }) => {
    expect(await opening(request)).toBeNull();
  });

  test('is 0 when the locked previous shift has a null night-stock sum', async ({ request }) => {
    ctx.mockPrisma.shift.findFirst.mockResolvedValue(SHIFTS.morning);
    ctx.mockPrisma.shiftLock.findUnique.mockResolvedValue({ is_locked: true });
    ctx.mockPrisma.user.findMany.mockResolvedValue([{ id: 10 }]);
    ctx.mockPrisma.dailyInventory.groupBy.mockResolvedValue([{ product_id: 1, _sum: { night_stock: null } }]);
    expect(await opening(request)).toBe(0);
  });
});

test('POST /api/inventory/daily: finalizing a non-first shift is allowed when the previous shift is missing from the database', async ({ request }) => {
  ctx.mockPrisma.inventoryLock.findUnique.mockResolvedValue({ is_locked: false, locked_by: 1, updated_at: new Date() }); // past date an admin unlocked
  ctx.mockPrisma.shift.findMany.mockResolvedValue([]);
  ctx.mockPrisma.shiftLock.findMany.mockResolvedValue([]);
  ctx.mockPrisma.product.findMany.mockImplementation(async ({ where } = {}) => (where?.id?.in ? where.id.in.map((id) => ({ id })) : [MILK]));
  ctx.mockPrisma.$transaction.mockImplementation(async (cb) =>
    cb({ dailyInventory: { upsert: async (a) => ({ id: 1, ...a.create }) }, shiftLock: { upsert: async () => ({ id: 9 }) } }));
  const res = await request.post('/api/inventory/daily', {
    headers: bearer(makeSalespersonToken()), data: { date: '2025-01-01', finalize: true, items: [{ product_id: 1 }] },
  });
  expect(res.status()).toBe(200);
});

test('GET /api/inventory/daily/:date/aggregate: a shift with no users is passed through', async ({ request }) => {
  // u10 → Morning, u30 → Evening; Midday has nobody
  const USERS = [{ id: 10, username: 'morning_user', shift_id: 1 }, { id: 30, username: 'evening_user', shift_id: 3 }];
  const ROWS = {
    10: [{ product_id: 1, created_by: 10, stock_5am: '20', night_stock: '8' }],
    30: [{ product_id: 1, created_by: 30, stock_3pm: '5', night_stock: '2' }],
  };
  const p = ctx.mockPrisma;
  p.product.findMany.mockResolvedValue([MILK, CURD]);
  p.dailyInventory.groupBy.mockResolvedValue([{ product_id: 1, _max: { opening_stock: '5' } }]);
  p.user.findMany.mockImplementation(async ({ where }) => USERS.filter((u) => where.shift_id.in.includes(u.shift_id)));
  p.dailyInventory.findMany.mockImplementation(async ({ where }) => where.created_by.in.flatMap((id) => ROWS[id] || []));
  const lock = (shift_id) => ({ shift_id, is_locked: true, locked_at: new Date('2025-01-01T08:00:00Z'), locker: { username: `locker${shift_id}` } });
  p.shiftLock.findMany.mockResolvedValue([lock(1), lock(3)]);

  const milk = (await (await request.get('/api/inventory/daily/2025-01-01/aggregate', { headers: bearer(makeAdminToken()) })).json()).products[0];
  // Evening opening = Morning night stock carried through Midday (8)
  expect(milk.shifts[1].opening).toBe(8);
  expect(milk.shifts[1].sold_qty).toBe(8);
  expect(milk.shifts[2].opening).toBe(8);
  expect(milk.shifts[2].sold_qty).toBe(11);
});

test('GET /api/inventory/daily/:date/shifts-summary: a null night-stock sum gives an opening of 0', async ({ request }) => {
  const p = ctx.mockPrisma;
  p.dailyInventory.groupBy.mockImplementation(async ({ where }) => (where.is_system_row ? [] : [{ product_id: 1, _sum: { night_stock: null } }]));
  p.user.findMany.mockResolvedValue([{ id: 10, username: 'u' }]);
  const body = await (await request.get('/api/inventory/daily/2025-01-01/shifts-summary', { headers: bearer(makeAdminToken()) })).json();
  expect(body.Midday.items[0].opening_stock).toBe(0);
});

test.describe('one salesperson\'s report uses the opening saved with their shift', () => {
  const row = (date, over) => ({
    product_id: 1, created_by: 2, date: new Date(date), product: { ...MILK, is_active: true },
    stock_5am: 0, stock_12pm: 10, stock_3pm: 0, route_return: 0, night_stock: 4, total_stock: 18, remaining: 14, ...over,
  });
  const report = async (request, path) =>
    (await (await request.get(`/api/reports/daily/${path}`, { headers: bearer(makeSalespersonToken()) })).json());
  const inventory = (rows) => ctx.mockPrisma.dailyInventory.findMany
    .mockImplementation(async ({ where }) => (where.is_system_row ? [{ product_id: 1, opening_stock: '50' }] : rows));

  test('a midday shift is not credited with the shop\'s day opening', async ({ request }) => {
    inventory([row('2025-01-01')]); // 8 handed over by Morning, although the day opened with 50
    const body = await report(request, '2025-01-01');
    expect(body.items[0]).toMatchObject({ opening_stock: 8, total_flow: 18, sold_qty: 14, total_sales: 700 });
    expect(body.totalAmount).toBe(700);
  });

  test('over a range the sold quantities of each day are added up', async ({ request }) => {
    inventory([row('2025-01-01'), row('2025-01-02', { night_stock: 1, total_stock: 12, remaining: 11 })]);
    const body = await report(request, '2025-01-01/2025-01-02');
    expect(body.items[0]).toMatchObject({ opening_stock: 8, sold_qty: 25, night_stock: 1, total_flow: 28, total_sales: 1250 });
  });
});
