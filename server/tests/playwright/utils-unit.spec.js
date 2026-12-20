'use strict';

/**
 * Unit tests for pure utilities: calculations, ledger maths, validation
 * schemas, AppError, asyncHandler and the engineering-contract constants.
 * No server or database involved.
 */

const { test, expect } = require('@playwright/test');
const { calculateInventoryStats } = require('../../utils/calculations');
const ledger = require('../../utils/customerLedger');
const { schemas, validate, parseId, parseDateParam, isRealCalendarDate } = require('../../utils/validate');
const AppError = require('../../utils/AppError');
const asyncHandler = require('../../middleware/asyncHandler');
const constants = require('../../utils/constants');

const fakeRes = () => {
  const res = { statusCode: null, body: null };
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (b) => { res.body = b; return res; };
  return res;
};
const parse = (schema, data) => schema.safeParse(data);

// ─── calculations ────────────────────────────────────────────────────────────

test.describe('calculateInventoryStats', () => {
  test('applies total_flow = opening + 5am + 12pm + 3pm + route_return and sold = flow − night', () => {
    const s = calculateInventoryStats({ opening_stock: 10, stock_5am: 20, stock_12pm: 8, stock_3pm: 6, route_return: 1, night_stock: 3 }, 50, 40);
    expect(s).toEqual({ totalFlow: 45, soldQty: 42, totalSales: 2100, totalProfit: 420 });
  });

  test('accepts Decimal-like strings and treats missing values as zero', () => {
    const s = calculateInventoryStats({ opening_stock: '1.5', stock_5am: '2.25', night_stock: null }, 10);
    expect(s.totalFlow).toBeCloseTo(3.75);
    expect(s.soldQty).toBeCloseTo(3.75);
    expect(s.totalProfit).toBeCloseTo(37.5); // purchase price defaults to 0
  });

  test('negative sold quantity (more left than received) yields negative sales, not an error', () => {
    const s = calculateInventoryStats({ stock_5am: 2, night_stock: 5 }, 10, 6);
    expect(s).toMatchObject({ soldQty: -3, totalSales: -30, totalProfit: -12 });
  });

  test('no prices → zero money', () => {
    expect(calculateInventoryStats({ stock_5am: 4 })).toMatchObject({ soldQty: 4, totalSales: 0, totalProfit: 0 });
  });
});

// ─── customer ledger maths ───────────────────────────────────────────────────

test.describe('customerLedger helpers', () => {
  const e = (id, date, amt) => ({ id, entry_date: new Date(date), signed_amount: amt });

  test('toPaise/fromPaise avoid floating-point drift', () => {
    expect(ledger.toPaise(0.1) + ledger.toPaise(0.2)).toBe(30);
    expect(ledger.toPaise('19.99')).toBe(1999);
    expect(ledger.fromPaise(1999)).toBe(19.99);
    expect(ledger.sumBalance([e(1, '2026-01-01', 0.1), e(2, '2026-01-01', 0.2)])).toBe(0.3);
  });

  test('entries sort by date then id; running balance follows that order', () => {
    const rows = [e(3, '2026-01-02', -50), e(1, '2026-01-02', 100), e(2, '2026-01-01', 30)];
    expect(ledger.sortEntries(rows).map((r) => r.id)).toEqual([2, 1, 3]);
    expect(ledger.withRunningBalance(rows).map((r) => r.running_balance)).toEqual([30, 130, 80]);
  });

  test('isLedgerNonNegative: zero is fine, any dip below zero (even if later repaid) is not', () => {
    expect(ledger.isLedgerNonNegative([])).toBe(true);
    expect(ledger.isLedgerNonNegative([e(1, '2026-01-01', 100), e(2, '2026-01-02', -100)])).toBe(true);
    expect(ledger.isLedgerNonNegative([e(1, '2026-01-01', 100), e(2, '2026-01-02', -100.01)])).toBe(false);
    // payment backdated before the credit it pays
    expect(ledger.isLedgerNonNegative([e(1, '2026-01-05', 100), e(2, '2026-01-01', -40), e(3, '2026-01-06', 40)])).toBe(false);
  });
});

// ─── validation helpers ──────────────────────────────────────────────────────

test.describe('parseId', () => {
  test('accepts positive integers (numeric strings included)', () => {
    expect(parseId('7')).toBe(7);
    expect(parseId(12)).toBe(12);
  });

  test('rejects zero, negatives, NaN and empty with a 400 AppError naming the parameter', () => {
    for (const bad of ['0', '-3', 'abc', '', undefined, null]) {
      let err;
      try { parseId(bad, 'Widget ID'); } catch (e) { err = e; }
      expect(err, String(bad)).toBeInstanceOf(AppError);
      expect(err.statusCode).toBe(400);
      expect(err.message).toBe('Invalid Widget ID: must be a positive integer');
    }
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

test.describe('validate()', () => {
  test('returns parsed data on success', () => {
    const req = { body: { username: 'a', password: 'b' } };
    const res = fakeRes();
    expect(validate(schemas.login, req, res)).toEqual({ username: 'a', password: 'b' });
    expect(res.statusCode).toBeNull();
  });

  test('sends 400 with the first issue message and returns null on failure', () => {
    const res = fakeRes();
    expect(validate(schemas.login, { body: {} }, res)).toBeNull();
    expect(res.statusCode).toBe(400);
    expect(res.body.message).toMatch(/expected string/); // zod's wording for a missing field
  });

  test('strips unknown keys (no mass assignment)', () => {
    const out = validate(schemas.login, { body: { username: 'a', password: 'b', role: 'admin', is_super_admin: true } }, fakeRes());
    expect(out).toEqual({ username: 'a', password: 'b' });
  });
});

// ─── schemas ─────────────────────────────────────────────────────────────────

test.describe('schemas', () => {
  test('register: bounds on username/password/mobile and role enum', () => {
    const ok = { username: 'u', password: '12345678' };
    expect(parse(schemas.register, ok).success).toBe(true);
    expect(parse(schemas.register, { ...ok, password: '1234567' }).success).toBe(false);
    expect(parse(schemas.register, { ...ok, username: 'x'.repeat(101) }).success).toBe(false);
    expect(parse(schemas.register, { ...ok, mobile: 'x'.repeat(21) }).success).toBe(false);
    expect(parse(schemas.register, { ...ok, role: 'owner' }).success).toBe(false);
    expect(parse(schemas.register, { ...ok, role: 'super_admin' }).success).toBe(true);
    expect(parse(schemas.register, { ...ok, shift_id: 0 }).success).toBe(false);
    expect(parse(schemas.register, { ...ok, shift_id: null }).success).toBe(true);
  });

  test('upsertInventory: strict date, at least one item, numeric-or-blank quantities', () => {
    const item = { product_id: 1, stock_received: 5 };
    expect(parse(schemas.upsertInventory, { date: '2026-04-03', items: [item] }).data.finalize).toBe(false);
    expect(parse(schemas.upsertInventory, { date: '2026-02-30', items: [item] }).success).toBe(false);
    expect(parse(schemas.upsertInventory, { date: '2026-04-03', items: [] }).success).toBe(false);
    expect(parse(schemas.upsertInventory, { date: '2026-04-03', items: [{ product_id: '12', night_stock: '' }] }).success).toBe(true);
    expect(parse(schemas.upsertInventory, { date: '2026-04-03', items: [{ product_id: 'x1' }] }).success).toBe(false);
  });

  test('createCustomer: name and mobile are both mandatory and trimmed; nothing else is accepted', () => {
    const ok = (d) => parse(schemas.createCustomer, d).success;
    expect(parse(schemas.createCustomer, { name: '  Ravi  ', mobile: ' 9876543210 ' }).data).toEqual({ name: 'Ravi', mobile: '9876543210' });
    expect(ok({ name: '   ', mobile: '9876543210' })).toBe(false);
    expect(ok({ name: 'A'.repeat(256), mobile: '9876543210' })).toBe(false);
    expect(ok({ name: 'A' })).toBe(false);
    expect(ok({ name: 'A', mobile: '' })).toBe(false);
    expect(ok({ name: 'A', mobile: '   ' })).toBe(false);
    expect(ok({ name: 'A', mobile: null })).toBe(false);
    expect(ok({ name: 'A', mobile: 9876543210 })).toBe(false);
    expect(ok({ mobile: '9876543210' })).toBe(false);
    // format: optional leading +, spaces/dashes allowed, 10–15 digits in total
    for (const good of ['9876543210', '+919876543210', '+91 98765 43210', '98765-43210', '9'.repeat(15)]) expect(ok({ name: 'A', mobile: good }), good).toBe(true);
    for (const bad of ['123456789', '9'.repeat(16), 'abcdefghij', '98765x3210', '(987)6543210', '++919876543210', '9876543210+', '+']) expect(ok({ name: 'A', mobile: bad }), bad).toBe(false);
    expect(ok({ name: 'A', mobile: '9'.repeat(21) })).toBe(false);
    // removed options are rejected rather than silently dropped
    expect(ok({ name: 'A', mobile: '9876543210', opening_balance: 10 })).toBe(false);
    expect(ok({ name: 'A', mobile: '9876543210', product_ids: [1] })).toBe(false);
  });

  test('createLedgerEntry: type enum, payment mode coupling, amount rules, date', () => {
    const credit = { type: 'CREDIT_GIVEN', amount: 12.5 };
    expect(parse(schemas.createLedgerEntry, credit).success).toBe(true);
    expect(parse(schemas.createLedgerEntry, { ...credit, payment_mode: 'CASH' }).success).toBe(false);
    expect(parse(schemas.createLedgerEntry, { type: 'PAYMENT', amount: 5 }).success).toBe(false);
    expect(parse(schemas.createLedgerEntry, { type: 'PAYMENT', amount: 5, payment_mode: 'CHEQUE' }).success).toBe(false);
    for (const mode of ['CASH', 'UPI', 'BANK']) {
      expect(parse(schemas.createLedgerEntry, { type: 'PAYMENT', amount: 5, payment_mode: mode }).success).toBe(true);
    }
    expect(parse(schemas.createLedgerEntry, { type: 'OPENING', amount: 5 }).success).toBe(false);
    expect(parse(schemas.createLedgerEntry, { type: 'REVERSAL', amount: 5 }).success).toBe(false);
    expect(parse(schemas.createLedgerEntry, { ...credit, amount: -1 }).success).toBe(false);
    expect(parse(schemas.createLedgerEntry, { ...credit, amount: 0.001 }).success).toBe(false);
    expect(parse(schemas.createLedgerEntry, { ...credit, entry_date: '2026-02-30' }).success).toBe(false);
    expect(parse(schemas.createLedgerEntry, { ...credit, note: 'x'.repeat(2001) }).success).toBe(false);
    expect(parse(schemas.createLedgerEntry, { ...credit, note: 'x'.repeat(2000) }).success).toBe(true);
    expect(parse(schemas.createLedgerEntry, { ...credit, product_ids: [3] }).success).toBe(true);
    expect(parse(schemas.createLedgerEntry, { type: 'PAYMENT', amount: 5, payment_mode: 'CASH', product_ids: [3] }).success).toBe(false);
  });

  test('updateLedgerEntry: every field optional but not an empty body; same limits as create', () => {
    const ok = (d) => parse(schemas.updateLedgerEntry, d).success;
    expect(ok({ amount: 10.5 })).toBe(true);
    expect(ok({ payment_mode: 'UPI' })).toBe(true);
    expect(ok({ entry_date: '2026-03-10' })).toBe(true);
    expect(ok({ note: null })).toBe(true);
    expect(ok({ note: '' })).toBe(true);
    expect(ok({ amount: 5, entry_date: '2026-03-10', payment_mode: 'BANK', note: 'x'.repeat(2000) })).toBe(true);
    expect(ok({})).toBe(false);
    expect(ok({ amount: 0 })).toBe(false);
    expect(ok({ amount: -3 })).toBe(false);
    expect(ok({ amount: 0.001 })).toBe(false);
    expect(ok({ payment_mode: 'CHEQUE' })).toBe(false);
    expect(ok({ entry_date: '2026-02-30' })).toBe(false);
    expect(ok({ note: 'x'.repeat(2001) })).toBe(false);
    expect(ok({ product_ids: [3, 4] })).toBe(true);
    expect(ok({ product_ids: [] })).toBe(true); // clears the products
    expect(ok({ product_ids: [0] })).toBe(false);
    expect(ok({ product_ids: ['a'] })).toBe(false);
  });

  test('updateCustomer needs a valid mobile (it cannot be cleared); reorder schemas need non-empty valid ids', () => {
    expect(parse(schemas.updateCustomer, { mobile: '9876543210' }).success).toBe(true);
    expect(parse(schemas.updateCustomer, { mobile: null }).success).toBe(false);
    expect(parse(schemas.updateCustomer, { mobile: '12' }).success).toBe(false);
    expect(parse(schemas.updateCustomer, {}).success).toBe(false);
    expect(parse(schemas.reorderProducts, { productOrders: [{ id: 1, display_order: 0 }] }).success).toBe(true);
    expect(parse(schemas.reorderProducts, { productOrders: [{ id: 0, display_order: 0 }] }).success).toBe(false);
    expect(parse(schemas.reorderCategories, { categoryOrders: [] }).success).toBe(false);
  });

  test('rate schemas: prices non-negative, dates strict', () => {
    const base = { product_id: 1, purchase_price: 0, selling_price: 0, effective_date: '2026-04-03' };
    expect(parse(schemas.createRate, base).success).toBe(true);
    expect(parse(schemas.createRate, { ...base, selling_price: -0.01 }).success).toBe(false);
    expect(parse(schemas.createRate, { ...base, effective_date: '2026-04-31' }).success).toBe(false);
    expect(parse(schemas.updateRate, { effective_date: 'soon' }).success).toBe(false);
    expect(parse(schemas.updateRate, {}).success).toBe(true);
  });
});

// ─── AppError / asyncHandler / constants ─────────────────────────────────────

test.describe('AppError and asyncHandler', () => {
  test('AppError is an operational Error carrying its status code', () => {
    const err = new AppError('nope', 418);
    expect(err).toBeInstanceOf(Error);
    expect(err).toMatchObject({ message: 'nope', statusCode: 418, isOperational: true });
  });

  test('asyncHandler forwards rejections to next() and does not call next on success', async () => {
    const boom = new AppError('boom', 400);
    let forwarded = null;
    await asyncHandler(async () => { throw boom; })({}, {}, (e) => { forwarded = e; });
    expect(forwarded).toBe(boom);

    let called = false;
    await asyncHandler(async (req, res) => { res.sent = true; })({}, {}, () => { called = true; });
    expect(called).toBe(false);
  });

  test('asyncHandler also catches synchronous throws inside the handler promise chain', async () => {
    let forwarded = null;
    await asyncHandler(() => Promise.reject(new Error('x')))({}, {}, (e) => { forwarded = e; });
    expect(forwarded.message).toBe('x');
  });
});

test.describe('engineering-contract constants', () => {
  test('values the rest of the system depends on have not drifted', () => {
    expect(constants.SYSTEM_USER_ID).toBe(1);
    expect(constants.BCRYPT_ROUNDS).toBe(10);
    expect(constants.MIN_PASSWORD_LENGTH).toBe(8);
    expect(constants.JWT_EXPIRES_IN).toBe(7200);
    expect(constants.AUTO_LOCK_HOUR).toBe(1);
    expect(constants.DB_TRANSACTION_TIMEOUT_MS).toBe(30000);
    expect(constants.PAYMENT_MODES).toEqual(['CASH', 'UPI', 'BANK']);
    expect(constants.LEDGER_TYPES).toEqual({ OPENING: 'OPENING', CREDIT_GIVEN: 'CREDIT_GIVEN', PAYMENT: 'PAYMENT', REVERSAL: 'REVERSAL' });
  });
});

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
