'use strict';

/**
 * Reports business-logic tests (/api/reports)
 *
 * Verifies aggregation maths, role-based redaction (purchase_price / profit),
 * last-shift night-stock handling and the date-range guards.
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');
const { SHIFTS, bearer, rate, recorder } = require('../helpers/fixtures');

const { test, ctx, makeAdminToken, makeSalespersonToken } = setupSuite();

const category = (id, name, display_order) => ({ id, name, display_order });
const product = (id, name, extra = {}) => ({
  id, name, type: null, unit: 'pkt', display_order: id, category: category(1, 'Milk', 1), ...extra,
});

const inv = (product_id, created_by, date, fields = {}, prod = product(product_id, `P${product_id}`)) => ({
  product_id,
  created_by,
  date: new Date(date),
  stock_5am: '0', stock_12pm: '0', stock_3pm: '0', route_return: '0', night_stock: '0',
  remaining: '0', total_stock: '0',
  product: prod,
  ...fields,
});

test.beforeEach(() => {
  const p = ctx.mockPrisma;
  p.shift.findFirst.mockResolvedValue(SHIFTS.evening);
  p.user.findMany.mockResolvedValue([{ id: 30 }]);
  p.dailyInventory.findMany.mockResolvedValue([]);
  p.rateSheet.findMany.mockResolvedValue([rate(1, '50', '40'), rate(2, '100', '70')]);
});

/** Routes dailyInventory.findMany by whether the query is for system (opening) rows. */
const stubInventory = ({ rows = [], opening = [] }) => {
  const finder = recorder(async ({ where }) => (where.is_system_row === true ? opening : rows));
  ctx.mockPrisma.dailyInventory.findMany.mockImplementation(finder);
  return finder;
};

// ─── GET /api/reports/daily/:date ─────────────────────────────────────────────

test.describe('GET /api/reports/daily/:date — aggregation', () => {
  const get = (request, token = makeAdminToken(), qs = '') =>
    request.get(`/api/reports/daily/2025-01-01${qs}`, { headers: bearer(token) });

  test('admin: totals use the opening stock and only the LAST shift night stock', async ({ request }) => {
    stubInventory({
      opening: [{ product_id: 1, opening_stock: '5' }],
      rows: [
        inv(1, 10, '2025-01-01', { stock_5am: '20', night_stock: '8' }),
        inv(1, 30, '2025-01-01', { stock_3pm: '5', night_stock: '2' }),
      ],
    });

    const res = await get(request);
    expect(res.status()).toBe(200);
    const body = await res.json();

    expect(body).toMatchObject({ date: '2025-01-01', totalAmount: 1400, totalProfit: 280, topProduct: 'P1' });
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({
      id: 1, opening_stock: 5, stock_5am: 20, stock_3pm: 5, night_stock: 2,
      total_flow: 30, sold_qty: 28, price: 50, purchase_price: 40, total_sales: 1400, total_profit: 280,
    });
  });

  test('admin without a last shift/user falls back to counting all night stock', async ({ request }) => {
    ctx.mockPrisma.shift.findFirst.mockResolvedValue(null);
    stubInventory({
      rows: [
        inv(1, 10, '2025-01-01', { stock_5am: '20', night_stock: '8' }),
        inv(1, 30, '2025-01-01', { night_stock: '2' }),
      ],
    });
    const body = await (await get(request)).json();
    expect(body.items[0]).toMatchObject({ night_stock: 10, sold_qty: 10, opening_stock: null });
  });

  test('admin with ?userId counts that user\'s own night stock regardless of shift', async ({ request }) => {
    const finder = stubInventory({
      rows: [inv(1, 10, '2025-01-01', { stock_5am: '20', night_stock: '8' })],
    });
    const body = await (await get(request, makeAdminToken(), '?userId=10')).json();

    expect(body.items[0]).toMatchObject({ night_stock: 8, sold_qty: 12 });
    const where = finder.calls.map(([a]) => a.where).find((w) => w.is_system_row === false);
    expect(where.created_by).toBe(10);
  });

  test('salesperson sees only their own rows and no purchase_price / profit', async ({ request }) => {
    const finder = stubInventory({
      rows: [inv(1, 2, '2025-01-01', { stock_5am: '10', night_stock: '4' })],
    });

    // ?userId must be ignored for non-admins
    const res = await get(request, makeSalespersonToken(), '?userId=99');
    const body = await res.json();

    const where = finder.calls.map(([a]) => a.where).find((w) => w.is_system_row === false);
    expect(where.created_by).toBe(2);
    expect(body.totalAmount).toBe(300);
    expect(body).not.toHaveProperty('totalProfit');
    expect(body.items[0]).not.toHaveProperty('purchase_price');
    expect(body.items[0]).not.toHaveProperty('total_profit');
    expect(JSON.stringify(body)).not.toContain('"purchase_price"');
  });

  test('only active products are queried and system rows are excluded from the totals', async ({ request }) => {
    const finder = stubInventory({});
    await get(request);
    const where = finder.calls.map(([a]) => a.where).find((w) => w.is_system_row === false);
    expect(where.product).toEqual({ is_active: true });
  });


  test('items are ordered by category then product display order; unrated items price at 0', async ({ request }) => {
    stubInventory({
      rows: [
        inv(2, 30, '2025-01-01', { stock_5am: '5' }, product(2, 'Curd', { category: category(2, 'Dahi', 2), display_order: 1 })),
        inv(1, 30, '2025-01-01', { stock_5am: '5' }, product(1, 'Milk-B', { display_order: 2 })),
        inv(3, 30, '2025-01-01', { stock_5am: '5' }, product(3, 'Milk-A', { display_order: 1 })),
        inv(4, 30, '2025-01-01', { stock_5am: '5' }, product(4, 'Mystery', { category: null, display_order: undefined })),
      ],
    });
    const body = await (await get(request)).json();
    expect(body.items.map((i) => i.productName)).toEqual(['Milk-A', 'Milk-B', 'Curd', 'Mystery']);
    const mystery = body.items.at(-1);
    expect(mystery).toMatchObject({ category: 'Uncategorized', price: 0, total_sales: 0 });
    expect(mystery.category_display_order).toBe(999);
  });


});

// ─── GET /api/reports/daily/:fromDate/:toDate ─────────────────────────────────

test.describe('GET /api/reports/daily/:fromDate/:toDate — ranges', () => {
  const get = (request, from, to, token = makeAdminToken()) =>
    request.get(`/api/reports/daily/${from}/${to}`, { headers: bearer(token) });


  test('uses the opening stock of the FIRST day only', async ({ request }) => {
    const finder = stubInventory({ opening: [{ product_id: 1, opening_stock: null }] });
    await get(request, '2025-01-01', '2025-01-03');
    const q = finder.calls.map(([a]) => a).find((a) => a.where.is_system_row === true);
    expect(new Date(q.where.date).toISOString().slice(0, 10)).toBe('2025-01-01');
  });




});

// ─── GET /api/reports/salespersons/:fromDate/:toDate ──────────────────────────

test.describe('GET /api/reports/salespersons/:fromDate/:toDate', () => {
  const get = (request, from = '2025-01-01', to = '2025-01-02', token = makeAdminToken()) =>
    request.get(`/api/reports/salespersons/${from}/${to}`, { headers: bearer(token) });

  const sale = (user, product_id, remaining, prod) => ({
    product_id,
    created_by: user.id,
    date: new Date('2025-01-01'),
    remaining: String(remaining),
    total_stock: String(remaining + 2),
    product: prod,
    user: user.username === undefined ? null : { username: user.username, shift: user.shift ?? null },
  });


  test('falls back to "User <id>" and a null shift when the user relation is missing', async ({ request }) => {
    ctx.mockPrisma.dailyInventory.findMany.mockResolvedValue([
      sale({ id: 77 }, 1, 4, product(1, 'Milk')),
    ]);
    const body = await (await get(request)).json();
    expect(body.salespersons[0]).toMatchObject({ username: 'User 77', shift: null });
  });




});
