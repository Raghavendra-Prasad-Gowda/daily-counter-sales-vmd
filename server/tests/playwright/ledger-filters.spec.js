'use strict';

/**
 * Unit tests for utils/ledgerFilters.js — query parsing, filtering and dropdown options.
 * No server or database involved.
 */

const { test, expect } = require('@playwright/test');
const { parseLedgerFilters, applyLedgerFilters, buildFilterOptions } = require('../../utils/ledgerFilters');
const AppError = require('../../utils/AppError');

const bad = (query) => {
  try { parseLedgerFilters(query); } catch (e) { return e; }
  return null;
};

test.describe('parseLedgerFilters', () => {
  test('returns nothing for an empty query and ignores blank values', () => {
    expect(parseLedgerFilters()).toEqual({});
    expect(parseLedgerFilters({})).toEqual({});
    expect(parseLedgerFilters({ type: '', from: ' ', q: '   ', product_id: null, min_amount: undefined })).toEqual({});
  });

  test('parses every filter', () => {
    expect(parseLedgerFilters({
      type: 'PAYMENT', from: '2026-01-01', to: '2026-01-31', product_id: '7', created_by: '3', q: '  Wedding ', min_amount: '10.5', max_amount: '99',
    })).toEqual({
      type: 'PAYMENT', from: '2026-01-01', to: '2026-01-31', productId: 7, createdBy: 3, q: 'wedding', minPaise: 1050, maxPaise: 9900,
    });
  });

  test('an equal from/to date and equal min/max amount are fine', () => {
    expect(parseLedgerFilters({ from: '2026-01-01', to: '2026-01-01', min_amount: '5', max_amount: '5' })).toMatchObject({ from: '2026-01-01', to: '2026-01-01', minPaise: 500, maxPaise: 500 });
  });

  test('caps the note search at 100 characters', () => {
    expect(parseLedgerFilters({ q: 'x'.repeat(300) }).q).toHaveLength(100);
  });

  test('rejects invalid values with a 400 AppError', () => {
    const cases = [
      [{ type: 'BOGUS' }, /type/i],
      [{ from: '01/02/2026' }, /from date/i],
      [{ to: '2026-02-30' }, /to date/i],
      [{ from: '2026-13-45' }, /from date/i],
      [{ to: '2026-00-10' }, /to date/i],
      [{ from: '2026-12-32' }, /from date/i],
      [{ from: '2026-03-01', to: '2026-02-01' }, /cannot be after/i],
      [{ product_id: 'abc' }, /product/i],
      [{ product_id: '0' }, /product/i],
      [{ created_by: '-2' }, /added by/i],
      [{ created_by: '1.5' }, /added by/i],
      [{ min_amount: '-1' }, /minimum amount/i],
      [{ max_amount: 'lots' }, /maximum amount/i],
      [{ min_amount: '50', max_amount: '10' }, /cannot be more/i],
    ];
    for (const [query, message] of cases) {
      const err = bad(query);
      expect(err, JSON.stringify(query)).toBeInstanceOf(AppError);
      expect(err.statusCode).toBe(400);
      expect(err.message).toMatch(message);
    }
  });
});

test.describe('applyLedgerFilters', () => {
  const entries = [
    { id: 1, type: 'OPENING', entry_date: new Date('2026-01-01T00:00:00Z'), signed_amount: 500, created_by: 1, note: 'Opening balance', products: [] },
    { id: 2, type: 'CREDIT_GIVEN', entry_date: new Date('2026-02-10T00:00:00Z'), signed_amount: 100.5, created_by: 2, note: 'Milk for Wedding', products: [{ product_id: 10 }, { product_id: 12 }] },
    { id: 3, type: 'PAYMENT', entry_date: new Date('2026-03-10T00:00:00Z'), signed_amount: -200, created_by: 2, note: null },
    { id: 4, type: 'REVERSAL', entry_date: new Date('2026-03-11T00:00:00Z'), signed_amount: 200, created_by: 1, note: 'Reversal of entry #3', products: [] },
  ];
  const ids = (f) => applyLedgerFilters(entries, f).map((e) => e.id);

  test('no filters keeps everything', () => {
    expect(ids({})).toEqual([1, 2, 3, 4]);
  });
  test('by type', () => expect(ids({ type: 'PAYMENT' })).toEqual([3]));
  test('by date range, inclusive at both ends', () => {
    expect(ids({ from: '2026-02-10', to: '2026-03-10' })).toEqual([2, 3]);
    expect(ids({ from: '2026-03-01' })).toEqual([3, 4]);
    expect(ids({ to: '2026-01-31' })).toEqual([1]);
  });
  test('by person', () => expect(ids({ createdBy: 2 })).toEqual([2, 3]));
  test('by product, including entries with no products array', () => {
    expect(ids({ productId: 12 })).toEqual([2]);
    expect(ids({ productId: 99 })).toEqual([]);
  });
  test('by note text, case-insensitive, entries without a note never match', () => {
    expect(ids({ q: 'wedding' })).toEqual([2]);
    expect(ids({ q: 'entry #3' })).toEqual([4]);
  });
  test('by absolute amount, so payments match on their size', () => {
    expect(ids({ minPaise: 20000 })).toEqual([1, 3, 4]);
    expect(ids({ maxPaise: 10050 })).toEqual([2]);
    expect(ids({ minPaise: 10050, maxPaise: 20000 })).toEqual([2, 3, 4]);
  });
  test('filters combine with AND', () => {
    expect(ids({ createdBy: 2, type: 'CREDIT_GIVEN', q: 'milk' })).toEqual([2]);
    expect(ids({ createdBy: 1, type: 'PAYMENT' })).toEqual([]);
  });
});

test.describe('buildFilterOptions', () => {
  test('lists each person and product once, sorted by name', () => {
    const entries = [
      { created_by: 2, creator: { username: 'priya' }, products: [{ product_id: 11, product: { name: 'Paneer' } }] },
      { created_by: 1, creator: { username: 'admin' }, products: [{ product_id: 10, product: { name: 'Curd' } }, { product_id: 11, product: { name: 'Paneer' } }] },
      { created_by: 2, creator: { username: 'priya' } },
    ];
    expect(buildFilterOptions(entries)).toEqual({
      users: [{ id: 1, name: 'admin' }, { id: 2, name: 'priya' }],
      products: [{ id: 10, name: 'Curd' }, { id: 11, name: 'Paneer' }],
    });
  });

  test('falls back to ids when names are missing, and handles an empty ledger', () => {
    expect(buildFilterOptions([{ created_by: 9, products: [{ product_id: 4 }] }])).toEqual({
      users: [{ id: 9, name: 'User #9' }],
      products: [{ id: 4, name: 'Product #4' }],
    });
    expect(buildFilterOptions([])).toEqual({ users: [], products: [] });
  });
});
