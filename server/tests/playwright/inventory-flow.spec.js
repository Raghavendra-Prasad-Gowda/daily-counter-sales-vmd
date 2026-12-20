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





});

// ─── POST /api/inventory/daily ───────────────────────────────────────────────

test.describe('POST /api/inventory/daily', () => {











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











});

// ─── Locks: validation ───────────────────────────────────────────────────────

test.describe('lock endpoints reject invalid dates with 400', () => {
});
