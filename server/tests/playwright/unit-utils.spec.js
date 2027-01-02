'use strict';

/**
 * Unit tests for the pure server building blocks: calculations, validate (schemas, parseId, dates),
 * AppError, asyncHandler, auth middleware, audit log writer, rates helper, customer-ledger maths and
 * rate-limit ceilings.
 */

const { expect } = require('@playwright/test');
const jwt = require('jsonwebtoken');
const { setupSuite } = require('../helpers/test-setup');
const { rate, recorder } = require('../helpers/fixtures');

const { test, ctx } = setupSuite();

const SECRET = 'test-secret-for-ci';

// Pure modules (no prisma dependency) can be required eagerly.
const { calculateInventoryStats } = require('../../utils/calculations');
const { schemas, validate, parseId, parseDateParam, isRealCalendarDate } = require('../../utils/validate');
const AppError = require('../../utils/AppError');
const asyncHandler = require('../../middleware/asyncHandler');
const constants = require('../../utils/constants');
const ledger = require('../../utils/customerLedger');

const fakeRes = () => {
  const res = { statusCode: 200, body: undefined };
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (b) => { res.body = b; return res; };
  return res;
};

// ─── calculateInventoryStats ──────────────────────────────────────────────────

test.describe('calculateInventoryStats', () => {
  test('computes flow, sold quantity, sales and profit', () => {
    const r = calculateInventoryStats(
      { opening_stock: 5, stock_5am: 10, stock_12pm: 4, stock_3pm: 3, route_return: 2, night_stock: 4 },
      50, 40,
    );
    expect(r).toEqual({ totalFlow: 24, soldQty: 20, totalSales: 1000, totalProfit: 200 });
  });

  test('accepts decimal strings as returned by Prisma Decimal columns', () => {
    const r = calculateInventoryStats(
      { opening_stock: '1.5', stock_5am: '2.25', stock_12pm: '0', stock_3pm: '0', route_return: '0', night_stock: '0.75' },
      '10'.length, 0,
    );
    expect(r.totalFlow).toBeCloseTo(3.75);
    expect(r.soldQty).toBeCloseTo(3);
  });

  test('missing/null/empty fields count as zero', () => {
    expect(calculateInventoryStats({})).toEqual({ totalFlow: 0, soldQty: 0, totalSales: 0, totalProfit: 0 });
    expect(calculateInventoryStats({ opening_stock: null, stock_5am: '', night_stock: undefined }, 10, 5))
      .toEqual({ totalFlow: 0, soldQty: 0, totalSales: 0, totalProfit: 0 });
  });

  test('negative sold quantity (night stock above flow) is preserved, not clamped', () => {
    const r = calculateInventoryStats({ stock_5am: 2, night_stock: 5 }, 10, 6);
    expect(r.soldQty).toBe(-3);
    expect(r.totalSales).toBe(-30);
    expect(r.totalProfit).toBe(-12);
  });

  test('profit is negative when purchase price exceeds selling price', () => {
    expect(calculateInventoryStats({ stock_5am: 10 }, 5, 8).totalProfit).toBe(-30);
  });
});

// ─── parseId / validate ───────────────────────────────────────────────────────

test.describe('parseId', () => {
  test('parses positive integers', () => {
    expect(parseId('7')).toBe(7);
    expect(parseId(12)).toBe(12);
  });

  for (const bad of ['abc', '42abc', '1.5', '', '0', '-3', undefined, null, NaN]) {
    test(`rejects ${String(bad) || "empty string"} (${typeof bad}) with a 400 AppError`, () => {
      let err;
      try { parseId(bad, 'Widget ID'); } catch (e) { err = e; }
      expect(err).toBeInstanceOf(AppError);
      expect(err.statusCode).toBe(400);
      expect(err.message).toBe('Invalid Widget ID: must be a positive integer');
    });
  }

  test('uses "ID" as the default label', () => {
    expect(() => parseId('x')).toThrow('Invalid ID: must be a positive integer');
  });
});

test.describe('validate()', () => {
  test('returns parsed data (with defaults) on success without touching res', () => {
    const res = fakeRes();
    const data = validate(schemas.upsertInventory, { body: { date: '2025-01-01', items: [{ product_id: 1 }] } }, res);
    expect(data.finalize).toBe(false);
    expect(res.body).toBeUndefined();
  });

  test('sends 400 with the first issue message and returns null on failure', () => {
    const res = fakeRes();
    const data = validate(schemas.login, { body: { username: '' } }, res);
    expect(data).toBeNull();
    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ message: 'Username is required' });
  });

  test('strips unknown keys (no mass assignment)', () => {
    const out = validate(schemas.login, { body: { username: 'a', password: 'b', role: 'admin', is_super_admin: true } }, fakeRes());
    expect(out).toEqual({ username: 'a', password: 'b' });
  });
});

test.describe('date helpers', () => {
  test('isRealCalendarDate rejects roll-over dates but ignores other formats', () => {
    expect(isRealCalendarDate('2026-02-28')).toBe(true);
    expect(isRealCalendarDate('2028-02-29')).toBe(true);   // leap year
    expect(isRealCalendarDate('2026-02-29')).toBe(false);
    expect(isRealCalendarDate('2026-04-31')).toBe(false);
    expect(isRealCalendarDate('2026-13-01')).toBe(false);
    expect(isRealCalendarDate('2026-04-03T10:00:00Z')).toBe(true); // not subject to the check
    expect(isRealCalendarDate(undefined)).toBe(true);
  });

  test('parseDateParam returns a Date or throws a 400 naming the field', () => {
    expect(parseDateParam('2026-04-03').toISOString()).toBe('2026-04-03T00:00:00.000Z');
    for (const bad of ['', undefined, 'nope', '2026-02-30']) {
      let err;
      try { parseDateParam(bad, 'startDate'); } catch (e) { err = e; }
      expect(err, String(bad)).toBeInstanceOf(AppError);
      expect(err.statusCode).toBe(400);
      expect(err.message).toMatch(/startDate/);
    }
  });
});

// ─── schemas ──────────────────────────────────────────────────────────────────

const ok = (schema, value) => schemas[schema].safeParse(value).success;

test.describe('Zod schemas', () => {
  test('login', () => {
    expect(ok('login', { username: 'a', password: 'b' })).toBe(true);
    expect(ok('login', { username: 'a' })).toBe(false);
    expect(ok('login', { username: '', password: 'x' })).toBe(false);
    expect(ok('login', { username: 1, password: 'x' })).toBe(false);
  });

  test('register', () => {
    const base = { username: 'bob', password: '12345678' };
    expect(ok('register', base)).toBe(true);
    expect(ok('register', { ...base, role: 'salesperson', shift_id: 2, mobile: '9999999999' })).toBe(true);
    expect(ok('register', { ...base, shift_id: null })).toBe(true);
    expect(ok('register', { ...base, password: '1234567' })).toBe(false);
    expect(ok('register', { ...base, role: 'owner' })).toBe(false);
    expect(ok('register', { ...base, username: 'x'.repeat(101) })).toBe(false);
    expect(ok('register', { ...base, mobile: '1'.repeat(21) })).toBe(false);
    expect(ok('register', { ...base, shift_id: 0 })).toBe(false);
    expect(ok('register', { ...base, shift_id: 1.5 })).toBe(false);
  });

  test('createProduct / updateProduct', () => {
    expect(ok('createProduct', { name: 'Milk', unit: 'L' })).toBe(true);
    expect(ok('createProduct', { name: 'Milk', unit: 'L', category_id: null, type: 'Toned' })).toBe(true);
    expect(ok('createProduct', { name: '', unit: 'L' })).toBe(false);
    expect(ok('createProduct', { name: 'Milk' })).toBe(false);
    expect(ok('createProduct', { name: 'x'.repeat(256), unit: 'L' })).toBe(false);
    expect(ok('createProduct', { name: 'Milk', unit: 'L', type: 'x'.repeat(101) })).toBe(false);
    expect(ok('createProduct', { name: 'Milk', unit: 'x'.repeat(51) })).toBe(false);
    expect(ok('createProduct', { name: 'Milk', unit: 'L', category_id: -1 })).toBe(false);

    expect(ok('updateProduct', {})).toBe(true);
    expect(ok('updateProduct', { is_active: false })).toBe(true);
    expect(ok('updateProduct', { is_active: 'no' })).toBe(false);
    expect(ok('updateProduct', { name: '' })).toBe(false);
    expect(ok('updateProduct', { unit: '' })).toBe(false);
  });

  test('createCategory / updateCategory', () => {
    expect(ok('createCategory', { name: 'Milk' })).toBe(true);
    expect(ok('createCategory', { name: 'Milk', description: 'd' })).toBe(true);
    expect(ok('createCategory', { name: '' })).toBe(false);
    expect(ok('createCategory', { name: 'M', description: 'd'.repeat(501) })).toBe(false);
    expect(ok('updateCategory', {})).toBe(true);
    expect(ok('updateCategory', { name: '' })).toBe(false);
    expect(ok('updateCategory', { is_active: true, description: 'ok' })).toBe(true);
  });

  test('createRate / updateRate', () => {
    const rateBody = { product_id: 1, purchase_price: 0, selling_price: 0, effective_date: '2025-01-01' };
    expect(ok('createRate', rateBody)).toBe(true);
    expect(ok('createRate', { ...rateBody, purchase_price: -0.01 })).toBe(false);
    expect(ok('createRate', { ...rateBody, selling_price: '5' })).toBe(false);
    expect(ok('createRate', { ...rateBody, product_id: 0 })).toBe(false);
    expect(ok('createRate', { ...rateBody, effective_date: '' })).toBe(false);
    expect(ok('updateRate', {})).toBe(true);
    expect(ok('updateRate', { is_current: false, selling_price: 3 })).toBe(true);
    expect(ok('updateRate', { selling_price: -1 })).toBe(false);
  });

  test('upsertInventory', () => {
    const base = { date: '2025-01-01', items: [{ product_id: 1 }] };
    expect(ok('upsertInventory', base)).toBe(true);
    expect(ok('upsertInventory', { ...base, finalize: true })).toBe(true);
    expect(ok('upsertInventory', { date: '2025-01-01', items: [{ product_id: '12', stock_received: '', night_stock: '3.5', route_return: 1, stock_3pm_received: 2 }] })).toBe(true);
    expect(ok('upsertInventory', { ...base, items: [] })).toBe(false);
    // Negative quantities are allowed; text and out-of-range values are not
    expect(ok('upsertInventory', { ...base, items: [{ product_id: 1, night_stock: -3, route_return: '-2.5' }] })).toBe(true);
    for (const bad of ['abc', '--3', 10000000, -10000000]) {
      expect(ok('upsertInventory', { ...base, items: [{ product_id: 1, night_stock: bad }] })).toBe(false);
    }
    expect(ok('upsertInventory', { ...base, date: '01-01-2025' })).toBe(false);
    expect(ok('upsertInventory', { ...base, items: [{ product_id: '1a' }] })).toBe(false);
    expect(ok('upsertInventory', { ...base, items: [{ product_id: 0 }] })).toBe(false);
    expect(ok('upsertInventory', { ...base, items: [{ product_id: 1, night_stock: null }] })).toBe(false);
  });

  test('password schemas enforce the minimum length', () => {
    expect(ok('resetPassword', { password: '12345678' })).toBe(true);
    expect(ok('resetPassword', { password: '1234567' })).toBe(false);
    expect(ok('changePassword', { currentPassword: 'x', newPassword: '12345678' })).toBe(true);
    expect(ok('changePassword', { currentPassword: '', newPassword: '12345678' })).toBe(false);
    expect(ok('changePassword', { currentPassword: 'x', newPassword: 'short' })).toBe(false);
  });

  test('updateUser / updateProfile', () => {
    expect(ok('updateUser', {})).toBe(true);
    expect(ok('updateUser', { role: 'admin', is_active: true, shift_id: null, mobile: '1', username: 'u' })).toBe(true);
    expect(ok('updateUser', { role: 'root' })).toBe(false);
    expect(ok('updateUser', { username: '' })).toBe(false);
    expect(ok('updateUser', { is_active: 1 })).toBe(false);
    expect(ok('updateProfile', { username: 'a', mobile: '9' })).toBe(true);
    expect(ok('updateProfile', { username: '' })).toBe(false);
    expect(ok('updateProfile', { mobile: '9'.repeat(21) })).toBe(false);
  });

  test('updateAppSettings accepts any key/value map but not arrays/scalars', () => {
    expect(ok('updateAppSettings', { a: 1, b: 'x', c: null })).toBe(true);
    expect(ok('updateAppSettings', [])).toBe(false);
    expect(ok('updateAppSettings', 'x')).toBe(false);
  });

  test('reorder schemas', () => {
    expect(ok('reorderProducts', { productOrders: [{ id: 1, display_order: 0 }] })).toBe(true);
    expect(ok('reorderProducts', { productOrders: [] })).toBe(false);
    expect(ok('reorderProducts', { productOrders: [{ id: 0, display_order: 1 }] })).toBe(false);
    expect(ok('reorderProducts', { productOrders: [{ id: 1, display_order: -1 }] })).toBe(false);
    expect(ok('reorderCategories', { categoryOrders: [{ id: 2, display_order: 3 }] })).toBe(true);
    expect(ok('reorderCategories', { categoryOrders: [{ id: 2 }] })).toBe(false);
    expect(ok('reorderCategories', {})).toBe(false);
  });

  test('createCustomer: name and mobile are both mandatory and trimmed; nothing else is accepted', () => {
    const okc = (d) => schemas.createCustomer.safeParse(d).success;
    expect(schemas.createCustomer.safeParse({ name: '  Ravi  ', mobile: ' 9876543210 ' }).data).toEqual({ name: 'Ravi', mobile: '9876543210' });
    expect(okc({ name: '   ', mobile: '9876543210' })).toBe(false);
    expect(okc({ name: 'A'.repeat(256), mobile: '9876543210' })).toBe(false);
    expect(okc({ name: 'A' })).toBe(false);
    expect(okc({ name: 'A', mobile: '' })).toBe(false);
    expect(okc({ name: 'A', mobile: '   ' })).toBe(false);
    expect(okc({ name: 'A', mobile: null })).toBe(false);
    expect(okc({ name: 'A', mobile: 9876543210 })).toBe(false);
    expect(okc({ mobile: '9876543210' })).toBe(false);
    // format: optional leading +, spaces/dashes allowed, 10–15 digits in total
    for (const good of ['9876543210', '+919876543210', '+91 98765 43210', '98765-43210', '9'.repeat(15)]) expect(okc({ name: 'A', mobile: good }), good).toBe(true);
    for (const bad of ['123456789', '9'.repeat(16), 'abcdefghij', '98765x3210', '(987)6543210', '++919876543210', '9876543210+', '+']) expect(okc({ name: 'A', mobile: bad }), bad).toBe(false);
    expect(okc({ name: 'A', mobile: '9'.repeat(21) })).toBe(false);
    // removed options are rejected rather than silently dropped
    expect(okc({ name: 'A', mobile: '9876543210', opening_balance: 10 })).toBe(false);
    expect(okc({ name: 'A', mobile: '9876543210', product_ids: [1] })).toBe(false);
  });

  test('updateCustomer needs a valid mobile; it cannot be cleared', () => {
    expect(ok('updateCustomer', { mobile: '9876543210' })).toBe(true);
    expect(ok('updateCustomer', { mobile: null })).toBe(false);
    expect(ok('updateCustomer', { mobile: '123' })).toBe(false);
    expect(ok('updateCustomer', {})).toBe(false);
  });

  test('createLedgerEntry cross-field rules', () => {
    expect(ok('createLedgerEntry', { type: 'CREDIT_GIVEN', amount: 10 })).toBe(true);
    expect(ok('createLedgerEntry', { type: 'PAYMENT', amount: 10, payment_mode: 'UPI' })).toBe(true);
    expect(ok('createLedgerEntry', { type: 'PAYMENT', amount: 10 })).toBe(false);
    expect(ok('createLedgerEntry', { type: 'CREDIT_GIVEN', amount: 10, payment_mode: 'CASH' })).toBe(false);
    expect(ok('createLedgerEntry', { type: 'PAYMENT', amount: 10, payment_mode: 'CHEQUE' })).toBe(false);
    expect(ok('createLedgerEntry', { type: 'REVERSAL', amount: 10 })).toBe(false);
    expect(ok('createLedgerEntry', { type: 'PAYMENT', amount: -1, payment_mode: 'CASH' })).toBe(false);
    expect(ok('createLedgerEntry', { type: 'PAYMENT', amount: 1, payment_mode: 'CASH', entry_date: '2025-01-01', note: 'x'.repeat(2001) })).toBe(false);
    expect(ok('createLedgerEntry', { type: 'CREDIT_GIVEN', amount: 1, note: 'x'.repeat(2000) })).toBe(true);
    expect(ok('createLedgerEntry', { type: 'CREDIT_GIVEN', amount: 1, product_ids: [5, 6] })).toBe(true);
    expect(ok('createLedgerEntry', { type: 'CREDIT_GIVEN', amount: 1, product_ids: [] })).toBe(true);
    expect(ok('createLedgerEntry', { type: 'CREDIT_GIVEN', amount: 1, product_ids: [0] })).toBe(false);
    expect(ok('createLedgerEntry', { type: 'PAYMENT', amount: 1, payment_mode: 'CASH', product_ids: [5] })).toBe(false);
    expect(ok('createLedgerEntry', { type: 'PAYMENT', amount: 1, payment_mode: 'BANK', entry_date: '01/01/2025' })).toBe(false);
  });

  test('updateLedgerEntry: every field optional but not an empty body; same limits as create', () => {
    const oku = (d) => schemas.updateLedgerEntry.safeParse(d).success;
    expect(oku({ amount: 10.5 })).toBe(true);
    expect(oku({ payment_mode: 'UPI' })).toBe(true);
    expect(oku({ entry_date: '2026-03-10' })).toBe(true);
    expect(oku({ note: null })).toBe(true);
    expect(oku({ note: '' })).toBe(true);
    expect(oku({ amount: 5, entry_date: '2026-03-10', payment_mode: 'BANK', note: 'x'.repeat(2000) })).toBe(true);
    expect(oku({})).toBe(false);
    expect(oku({ amount: 0 })).toBe(false);
    expect(oku({ amount: -3 })).toBe(false);
    expect(oku({ amount: 0.001 })).toBe(false);
    expect(oku({ payment_mode: 'CHEQUE' })).toBe(false);
    expect(oku({ entry_date: '2026-02-30' })).toBe(false);
    expect(oku({ note: 'x'.repeat(2001) })).toBe(false);
    expect(oku({ product_ids: [3, 4] })).toBe(true);
    expect(oku({ product_ids: [] })).toBe(true); // clears the products
    expect(oku({ product_ids: [0] })).toBe(false);
    expect(oku({ product_ids: ['a'] })).toBe(false);
  });
});

// ─── AppError / asyncHandler / constants ──────────────────────────────────────

test.describe('AppError', () => {
  test('is an operational Error carrying message and status', () => {
    const e = new AppError('nope', 418);
    expect(e).toBeInstanceOf(Error);
    expect(e.message).toBe('nope');
    expect(e.statusCode).toBe(418);
    expect(e.isOperational).toBe(true);
    expect(e.stack).toBeTruthy();
  });
});

test.describe('asyncHandler', () => {
  test('forwards rejections to next()', async () => {
    const err = new Error('boom');
    const next = recorder();
    await asyncHandler(async () => { throw err; })({}, {}, next);
    expect(next.calls).toEqual([[err]]);
  });

  test('does not call next() when the handler resolves', async () => {
    const next = recorder();
    await asyncHandler(async (req, res) => { res.sent = true; })({}, {}, next);
    expect(next.calls).toHaveLength(0);
  });
});

test.describe('constants', () => {
  test('keeps the documented contract values', () => {
    expect(constants).toMatchObject({
      SYSTEM_USER_ID: 1,
      MIN_PASSWORD_LENGTH: 8,
      BCRYPT_ROUNDS: 10,
      JWT_EXPIRES_IN: 7200,
      AUTO_LOCK_HOUR: 1,
      DB_TRANSACTION_TIMEOUT_MS: 30000,
    });
    expect(constants.PAYMENT_MODES).toEqual(['CASH', 'UPI', 'BANK']);
    expect(Object.keys(constants.LEDGER_TYPES)).toEqual(['OPENING', 'CREDIT_GIVEN', 'PAYMENT', 'REVERSAL']);
  });
});

// ─── auth middleware ──────────────────────────────────────────────────────────

test.describe('auth middleware', () => {
  // Loaded lazily: the module must bind to the mocked Prisma client, which exists only once the suite has started.
  const mw = () => require('../../middleware/auth.middleware');
  const sign = (payload, secret = SECRET, opts = { expiresIn: '1h' }) => jwt.sign(payload, secret, opts);

  const run = (req) => new Promise((resolve) => {
    const res = fakeRes();
    const originalJson = res.json;
    res.json = (b) => { originalJson(b); resolve({ res, nextCalled: false, req }); return res; };
    req.headers = req.headers || {};
    req.cookies = req.cookies || {};
    mw().verifyToken(req, res, () => resolve({ res, nextCalled: true, req }));
  });

  test('accepts the httpOnly cookie token and populates req.user', async () => {
    ctx.mockPrisma.user.count.mockResolvedValue(1); // the super-admin flag is re-checked in the database
    const req = { cookies: { token: sign({ id: 5, role: 'admin', isSuperAdmin: true }) } };
    const out = await run(req);
    expect(out.nextCalled).toBe(true);
    expect(req.user).toEqual({ id: 5, role: 'admin', is_super_admin: true });
  });

  test('401 when the account no longer is active with the role in the token', async () => {
    let asked;
    ctx.mockPrisma.user.count.mockImplementation(async (args) => { asked = args; return 0; });
    const out = await run({ cookies: { token: sign({ id: 5, role: 'admin' }) } });
    expect(out.nextCalled).toBe(false);
    expect(out.res.statusCode).toBe(401);
    expect(asked).toEqual({ where: { id: 5, role: 'admin', is_active: true, token_version: 0 } });
  });

  test('checks the version the token was signed with, so a password change ends it', async () => {
    let asked;
    ctx.mockPrisma.user.count.mockImplementation(async (args) => { asked = args; return 0; });
    const out = await run({ cookies: { token: sign({ id: 5, role: 'salesperson', tv: 3 }) } });
    expect(asked.where.token_version).toBe(3);
    expect(out.res.statusCode).toBe(401);
  });

  test('accepts the Authorization Bearer header', async () => {
    const req = { headers: { authorization: `Bearer ${sign({ id: 6, role: 'salesperson' })}` } };
    const out = await run(req);
    expect(out.nextCalled).toBe(true);
    expect(req.user).toEqual({ id: 6, role: 'salesperson', is_super_admin: false });
  });

  test('accepts the legacy x-access-token header', async () => {
    const req = { headers: { 'x-access-token': sign({ id: 7, role: 'admin' }) } };
    const out = await run(req);
    expect(out.nextCalled).toBe(true);
    expect(req.user.id).toBe(7);
  });

  test('cookie takes priority over the Authorization header', async () => {
    const req = {
      cookies: { token: sign({ id: 1, role: 'admin' }) },
      headers: { authorization: `Bearer ${sign({ id: 2, role: 'salesperson' })}` },
    };
    await run(req);
    expect(req.user.id).toBe(1);
  });

  test('403 when no token is supplied', async () => {
    const out = await run({});
    expect(out.nextCalled).toBe(false);
    expect(out.res.statusCode).toBe(403);
    expect(out.res.body.message).toBe('No token provided!');
  });

  test('401 for tampered, wrong-secret, malformed and expired tokens', async () => {
    const tokens = [
      sign({ id: 1, role: 'admin' }, 'other-secret'),
      sign({ id: 1, role: 'admin' }).slice(0, -3) + 'abc',
      'not.a.jwt',
      sign({ id: 1, role: 'admin' }, SECRET, { expiresIn: -10 }),
      jwt.sign({ id: 1, role: 'admin' }, '', { algorithm: 'none' }),
    ];
    for (const t of tokens) {
      const out = await run({ headers: { authorization: `Bearer ${t}` } });
      expect(out.nextCalled, t).toBe(false);
      expect(out.res.statusCode, t).toBe(401);
      expect(out.res.body.message).toBe('Unauthorized!');
    }
  });

  test('"Bearer" with no token behaves as no token', async () => {
    const out = await run({ headers: { authorization: 'Bearer' } });
    expect(out.res.statusCode).toBe(403);
  });

  test('isAdmin allows only role=admin', () => {
    const cases = [['admin', true], ['salesperson', false], [undefined, false]];
    for (const [role, allowed] of cases) {
      const res = fakeRes();
      let called = false;
      mw().isAdmin({ user: { role } }, res, () => { called = true; });
      expect(called).toBe(allowed);
      if (!allowed) {
        expect(res.statusCode).toBe(403);
        expect(res.body.message).toBe('Require Admin Role!');
      }
    }
  });

  test('isSuperAdmin requires role=admin AND the super-admin flag', () => {
    const cases = [
      [{ role: 'admin', is_super_admin: true }, true],
      [{ role: 'admin', is_super_admin: false }, false],
      [{ role: 'salesperson', is_super_admin: true }, false],
      [{ role: 'admin' }, false],
    ];
    for (const [user, allowed] of cases) {
      const res = fakeRes();
      let called = false;
      mw().isSuperAdmin({ user }, res, () => { called = true; });
      expect(called, JSON.stringify(user)).toBe(allowed);
      if (!allowed) expect(res.body.message).toBe('Require Super Admin Role!');
    }
  });
});

// ─── audit log writer ─────────────────────────────────────────────────────────

test.describe('createAuditLog', () => {
  test('serialises old/new values and normalises ids and IP', async () => {
    const { createAuditLog, AUDIT_ACTIONS } = require('../../utils/auditLog');
    const create = recorder();
    ctx.mockPrisma.auditLog.create.mockImplementation(create);

    await createAuditLog({
      userId: 3, action: AUDIT_ACTIONS.USER_UPDATED, tableName: 'users', recordId: '12',
      oldValues: { a: 1 }, newValues: { a: 2 }, ipAddress: '1.2.3.4',
    });

    expect(create.calls[0][0].data).toEqual({
      user_id: 3, action: 'USER_UPDATED', table_name: 'users', record_id: 12,
      old_values: '{"a":1}', new_values: '{"a":2}', ip_address: '1.2.3.4', outcome: 'SUCCESS',
    });
  });

  test('defaults optional fields to null', async () => {
    const { createAuditLog } = require('../../utils/auditLog');
    const create = recorder();
    ctx.mockPrisma.auditLog.create.mockImplementation(create);
    await createAuditLog({ userId: 1, action: 'X', tableName: 't' });
    expect(create.calls[0][0].data).toMatchObject({ record_id: null, old_values: null, new_values: null, ip_address: null });
  });

  test('uses the supplied transaction client instead of the singleton', async () => {
    const { createAuditLog } = require('../../utils/auditLog');
    const singleton = recorder();
    ctx.mockPrisma.auditLog.create.mockImplementation(singleton);
    const txCreate = recorder();
    await createAuditLog({ userId: 1, action: 'X', tableName: 't', outcome: 'FAILED', tx: { auditLog: { create: txCreate } } });
    expect(txCreate.calls).toHaveLength(1);
    expect(txCreate.calls[0][0].data.outcome).toBe('FAILED');
    expect(singleton.calls).toHaveLength(0);
  });
});

// ─── ratesHelper ──────────────────────────────────────────────────────────────

test.describe('getRatesMapForDate', () => {
  const load = () => require('../../utils/ratesHelper').getRatesMapForDate;

  test('queries rates effective on or before the END of the given day', async () => {
    const finder = recorder(async () => []);
    ctx.mockPrisma.rateSheet.findMany.mockImplementation(finder);
    await load()('2025-03-10');
    const lte = finder.calls[0][0].where.effective_date.lte;
    expect(lte.getHours()).toBe(23);
    expect(lte.getMinutes()).toBe(59);
  });

  test('keeps one rate per product — the newest calendar day wins', async () => {
    ctx.mockPrisma.rateSheet.findMany.mockResolvedValue([
      rate(1, '10', '5', { id: 1, effective_date: new Date('2024-01-01') }),
      rate(1, '12', '6', { id: 2, effective_date: new Date('2024-06-01') }),
      rate(2, '20', '9', { id: 3, effective_date: new Date('2024-02-01') }),
    ]);
    const map = await load()('2025-01-01');
    expect(map[1].selling_price).toBe('12');
    expect(map[2].selling_price).toBe('20');
    expect(Object.keys(map)).toHaveLength(2);
  });

  test('same-day ties: is_current first, then the highest id; time of day is ignored', async () => {
    ctx.mockPrisma.rateSheet.findMany.mockResolvedValue([
      rate(1, 'late-noncurrent', '1', { id: 9, is_current: false, effective_date: new Date('2024-06-01T22:00:00') }),
      rate(1, 'early-current', '1', { id: 3, is_current: true, effective_date: new Date('2024-06-01T01:00:00') }),
      rate(2, 'low-id', '1', { id: 4, is_current: false, effective_date: new Date('2024-06-01T10:00:00') }),
      rate(2, 'high-id', '1', { id: 8, is_current: false, effective_date: new Date('2024-06-01T10:00:00') }),
    ]);
    const map = await load()('2025-01-01');
    expect(map[1].selling_price).toBe('early-current');
    expect(map[2].selling_price).toBe('high-id');
  });

  test('returns an empty map when nothing is effective yet', async () => {
    ctx.mockPrisma.rateSheet.findMany.mockResolvedValue([]);
    expect(await load()('2000-01-01')).toEqual({});
  });
});

// ─── customerLedger maths ─────────────────────────────────────────────────────

test.describe('customerLedger helpers', () => {
  const e = (id, date, amt) => ({ id, entry_date: date, signed_amount: amt });

  test('toPaise/fromPaise avoid floating point drift', () => {
    expect(ledger.toPaise(0.1) + ledger.toPaise(0.2)).toBe(30);
    expect(ledger.fromPaise(ledger.toPaise('19.99'))).toBe(19.99);
  });

  test('sortEntries is chronological then by id, without mutating input', () => {
    const input = [e(3, '2025-01-02', 1), e(2, '2025-01-01', 1), e(1, '2025-01-01', 1)];
    const sorted = ledger.sortEntries(input);
    expect(sorted.map((x) => x.id)).toEqual([1, 2, 3]);
    expect(input.map((x) => x.id)).toEqual([3, 2, 1]);
  });

  test('withRunningBalance and sumBalance', () => {
    const entries = [e(1, '2025-01-01', '100.10'), e(2, '2025-01-02', '-40.05'), e(3, '2025-01-03', 10)];
    expect(ledger.withRunningBalance(entries).map((x) => x.running_balance)).toEqual([100.1, 60.05, 70.05]);
    expect(ledger.sumBalance(entries)).toBe(70.05);
    expect(ledger.sumBalance([])).toBe(0);
  });

  test('ledgerFloor is the lowest running balance in paise, never above 0', () => {
    expect(ledger.ledgerFloor([])).toBe(0);
    expect(ledger.ledgerFloor([e(1, '2025-01-01', 100), e(2, '2025-01-02', -100)])).toBe(0); // never below zero
    expect(ledger.ledgerFloor([e(1, '2025-01-01', 100), e(2, '2025-01-02', -150.5)])).toBe(-5050);
    expect(ledger.ledgerFloor([e(1, '2025-01-01', 100), e(2, '2025-01-02', -150), e(3, '2025-01-03', 200)])).toBe(-5000); // the dip counts even if it recovers
    expect(ledger.ledgerFloor([e(1, '2025-01-05', 100), e(2, '2025-01-01', -50)])).toBe(-5000); // ordered by date, not id
  });

});

// ─── rate-limit ceilings ──────────────────────────────────────────────────────

test.describe('limitFromEnv (rate-limit ceilings)', () => {
  const { limitFromEnv } = require('../../utils/rateLimitConfig');

  test('unset or blank keeps the production default', () => {
    expect(limitFromEnv('X', 20, {})).toBe(20);
    expect(limitFromEnv('X', 20, { X: '' })).toBe(20);
  });

  test('a positive whole number raises or lowers the limit', () => {
    expect(limitFromEnv('X', 20, { X: '200' })).toBe(200);
    expect(limitFromEnv('X', 20, { X: '5' })).toBe(5);
  });

  test('junk, zero, negative and fractional values fall back, so a typo never disables a limiter', () => {
    for (const bad of ['abc', '0', '-5', '1.5', 'Infinity', 'NaN', ' ']) {
      expect(limitFromEnv('X', 20, { X: bad }), bad).toBe(20);
    }
  });

  test('reads process.env by default', () => {
    process.env.__LIMIT_TEST = '77';
    try { expect(limitFromEnv('__LIMIT_TEST', 1)).toBe(77); } finally { delete process.env.__LIMIT_TEST; }
  });
});
