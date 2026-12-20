'use strict';

/**
 * Unit tests for pure utilities not covered in unit-utils.spec.js: date
 * helpers, validation rules and schema limits, and rate-limit env parsing.
 * No server or database involved.
 */

const { test, expect } = require('@playwright/test');
const { schemas, validate, parseDateParam, isRealCalendarDate } = require('../../utils/validate');
const AppError = require('../../utils/AppError');

const fakeRes = () => {
  const res = { statusCode: null, body: null };
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (b) => { res.body = b; return res; };
  return res;
};
const parse = (schema, data) => schema.safeParse(data);

// ─── validation helpers ──────────────────────────────────────────────────────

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
