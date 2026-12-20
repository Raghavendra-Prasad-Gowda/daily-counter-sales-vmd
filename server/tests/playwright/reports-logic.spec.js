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









});

// ─── GET /api/reports/daily/:fromDate/:toDate ─────────────────────────────────

test.describe('GET /api/reports/daily/:fromDate/:toDate — ranges', () => {
  const get = (request, from, to, token = makeAdminToken()) =>
    request.get(`/api/reports/daily/${from}/${to}`, { headers: bearer(token) });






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
