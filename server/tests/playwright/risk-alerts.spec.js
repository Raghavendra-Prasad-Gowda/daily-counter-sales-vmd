'use strict';

/** utils/riskAlerts.js — which changes get a card. */

const { test, expect } = require('@playwright/test');
const { riskOf, stockRiskOf } = require('../../utils/riskAlerts');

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
