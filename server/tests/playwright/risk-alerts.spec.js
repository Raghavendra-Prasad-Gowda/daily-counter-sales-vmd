'use strict';

/** utils/riskAlerts.js — which changes get a card. */

const { test, expect } = require('@playwright/test');
const { riskOf, stockRiskOf, groupRisks, repeatedFailure } = require('../../utils/riskAlerts');

const TODAY = '2026-12-31';
const risk = (action, details = {}) => riskOf(action, details, TODAY);

test('deletes, resets, account, price and MFA changes are flagged', () => {
  for (const action of [
    'USER_REGISTERED', 'USER_DELETED', 'PASSWORD_RESET', 'MFA_DISABLED', 'MFA_REQUIRED_UNSET', 'SETTINGS_UPDATED',
    'RATE_CREATED', 'RATE_DEACTIVATED', 'PRODUCT_DELETED', 'CATEGORY_DELETED', 'CUSTOMER_DELETED',
    'CUSTOMER_CREDIT_RESET', 'LEDGER_ENTRY_DELETED',
  ]) expect(risk(action), action).toBeTruthy();
});

test('normal daily work is quiet', () => {
  for (const action of [
    'LOGIN', 'LOGOUT', 'FAILED_LOGIN', 'SHIFT_FINALIZED', 'DAY_LOCKED', 'SHIFT_LOCKED', 'AUTO_LOCKED',
    'CUSTOMER_CREATED', 'CUSTOMER_UPDATED', 'LEDGER_ENTRY_CREATED', 'PRODUCT_CREATED', 'CATEGORY_UPDATED', 'MFA_ENABLED',
  ]) expect(risk(action), action).toBeNull();
});

test('a credit entry edit is flagged for amount or date, not for a note', () => {
  expect(risk('LEDGER_ENTRY_UPDATED', { changed: 'amount', entryType: 'PAYMENT' })).toBe('Customer payment amount changed');
  expect(risk('LEDGER_ENTRY_UPDATED', { changed: 'note, entry_date', entryType: 'CREDIT_GIVEN' })).toBe('Customer credit date changed');
  expect(risk('LEDGER_ENTRY_UPDATED', { changed: 'note, payment_mode, products' })).toBeNull();
  expect(risk('LEDGER_ENTRY_UPDATED', {})).toBeNull();
  expect(risk('LEDGER_ENTRY_DELETED', { entryType: 'OPENING' })).toBe('Opening balance deleted');
});

test('unlocks are flagged for past days only', () => {
  expect(risk('DAY_UNLOCKED', { businessDate: '2026-12-30' })).toBe('Past day unlocked');
  expect(risk('DAY_UNLOCKED', { businessDate: TODAY })).toBeNull();
  expect(risk('SHIFT_UNLOCKED', { businessDate: '2026-12-30' })).toBe('Past shift unlocked');
  expect(risk('SHIFT_UNLOCKED', { businessDate: TODAY })).toBeNull();
});

test('account, rate, product and password rules look at the details', () => {
  expect(risk('USER_UPDATED', { changed: 'role' })).toBeTruthy();
  expect(risk('USER_UPDATED', {})).toBeNull();
  expect(risk('PASSWORD_CHANGED', { role: 'admin' })).toBe('Admin password changed');
  expect(risk('PASSWORD_CHANGED', { role: 'salesperson' })).toBeNull();
  expect(risk('RATE_UPDATED', { oldSellingPrice: '50', newSellingPrice: '40' })).toBeTruthy();
  expect(risk('RATE_UPDATED', { oldCostPrice: '40', newCostPrice: '41' })).toBeTruthy();
  expect(risk('RATE_UPDATED', { oldSellingPrice: '50', newSellingPrice: '50' })).toBeNull();
  expect(risk('PRODUCT_UPDATED', { deactivated: true })).toBe('Product removed');
  expect(risk('PRODUCT_UPDATED', { changed: 'name' })).toBeNull();
  expect(risk('CATEGORY_UPDATED', { deactivated: true })).toBeTruthy();
});

const row = (stock_5am, night_stock, extra = {}) => ({
  product_id: 1, stock_5am, stock_12pm: 0, stock_3pm: 0, route_return: 0, night_stock,
  total_stock: stock_5am, remaining: stock_5am - night_stock, ...extra,
});
const stock = (before, after, { date = TODAY, finalize = false } = {}) =>
  stockRiskOf({ before, after, date, finalize, today: TODAY, names: new Map([[1, 'Milk']]) });

test('first saves, unchanged saves and small corrections today are quiet', () => {
  expect(stock([], [row(10, 2)])).toBeNull();
  expect(stock([row(10, 0)], [row(10, 4)], { finalize: true })).toBeNull();
  expect(stock([row(10, 2)], [row(8, 2)])).toBeNull();
  expect(stock([row(10, 2)], [row(10, 2)], { date: '2026-01-01' })).toBeNull();
});

test('wiped, halved and older-date stock changes are flagged', () => {
  expect(stock([row(10, 0)], [row(0, 0)]).title).toBe('Saved stock received wiped');
  expect(stock([row(10, 0)], [row(4, 0)]).title).toBe('Stock received more than halved');
  expect(stock([row(10, 0)], [row(9, 0)], { date: '2026-12-30' })).toBeNull();
  const older = stock([row(10, 0)], [row(9, 1)], { date: '2026-12-29' });
  expect(older.title).toBe('Stock changed for an older date');
  expect(older.lines).toEqual(['Milk: received 10 → 9, left 0 → 1']);
});

test('a submit that leaves more than was available is flagged, a draft is not', () => {
  const over = row(5, 8);
  expect(stock([], [over], { finalize: true }).lines).toEqual(['Milk: 8 left of 5']);
  expect(stock([], [over])).toBeNull();
});

test('a new entry is flagged when it is old, large or more than was owed', () => {
  const entry = { entryType: 'PAYMENT', businessDate: TODAY, newAmount: 100 };
  const created = (extra) => risk('LEDGER_ENTRY_CREATED', { ...entry, ...extra });
  expect(created({})).toBeNull();
  expect(created({ businessDate: '2026-12-30' })).toBeNull(); // yesterday is normal late entry
  expect(created({ businessDate: '2026-12-29' })).toBe('Customer payment: backdated');
  expect(created({ newAmount: 4999.99 })).toBeNull();
  expect(created({ newAmount: 5000, excess: true })).toBe('Customer payment: large amount, more than was owed');
});

test('LARGE_AMOUNT_ALERT changes the limit, 0 turns it off and junk keeps the default', () => {
  const amount = (value) => risk('LEDGER_ENTRY_CREATED', { entryType: 'CREDIT_GIVEN', businessDate: TODAY, newAmount: value });
  try {
    process.env.LARGE_AMOUNT_ALERT = '200';
    expect(amount(200)).toBe('Customer credit: large amount');
    process.env.LARGE_AMOUNT_ALERT = '0';
    expect(amount(1e6)).toBeNull();
    process.env.LARGE_AMOUNT_ALERT = 'lots';
    expect(amount(5000)).toBeTruthy();
  } finally {
    delete process.env.LARGE_AMOUNT_ALERT;
  }
});

test('selling below cost has its own title', () => {
  expect(risk('RATE_CREATED', { newSellingPrice: 39, newCostPrice: 40 })).toBe('Selling price set below cost price');
  expect(risk('RATE_UPDATED', { oldSellingPrice: 45, newSellingPrice: 39, newCostPrice: 40 })).toBe('Selling price set below cost price');
});

test('the fifth failed sign-in on one account within 10 minutes is flagged once', () => {
  const at = (minute) => repeatedFailure('Ravi', minute * 60000);
  expect([at(0), at(1), at(2), at(3), at(4), at(5)]).toEqual([false, false, false, false, true, false]);
  expect(repeatedFailure('other', 5 * 60000)).toBe(false);
  expect(at(30)).toBe(false); // the window has passed
  expect(risk('FAILED_LOGIN', { reason: 'account_inactive' })).toBe('Sign-in attempt on a deactivated account');
  const wrong = () => risk('MFA_FAILED', { account: 'boss' });
  expect([wrong(), wrong(), wrong(), wrong(), wrong()].at(-1)).toBe('5 failed sign-ins in 10 minutes');
});

test('only yesterday closing with unsubmitted shifts is flagged', () => {
  const closed = (businessDate, unsubmitted) => risk('AUTO_LOCKED', { businessDate, unsubmitted });
  expect(closed('2026-12-30', 'Evening')).toBe('Shift not submitted before the auto-lock');
  expect(closed('2026-12-30', undefined)).toBeNull();
  expect(closed('2026-12-20', 'Evening')).toBeNull();
});

test('more than three alike cards from one save become one', () => {
  const card = (i, title = 'Big') => ({ title, details: { user: 'a', recordId: i, customer: i === 4 ? undefined : `C${i}`, newAmount: 10 * i } });
  expect(groupRisks([1, 2, 3].map((i) => card(i)))).toHaveLength(3);
  const grouped = groupRisks([...[1, 2, 3, 4].map((i) => card(i)), card(9, 'Other')]);
  expect(grouped.map((g) => g.title)).toEqual(['Big (4 entries)', 'Other']);
  expect(grouped[0].details.lines).toEqual(['C1: ₹10', 'C2: ₹20', 'C3: ₹30', '#4: ₹40']);
});
