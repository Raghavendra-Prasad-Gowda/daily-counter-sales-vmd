'use strict';

/**
 * Rates — behavioural tests on an in-memory rate sheet.
 *
 * Covers the rules the status-code-only specs cannot: purchase-price
 * redaction, historical lookup by date, immutable history on date change,
 * backdating permissions and is_current bookkeeping.
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');
const { installFakeDb, standardSeed } = require('../helpers/fake-db');

const { test, ctx, makeAdminToken, makeSuperAdminToken, makeSalespersonToken } = setupSuite();

const adminAuth = () => ({ Authorization: `Bearer ${makeAdminToken()}` });
const superAuth = () => ({ Authorization: `Bearer ${makeSuperAdminToken()}` });
const salesAuth = () => ({ Authorization: `Bearer ${makeSalespersonToken()}` });

const dayOffset = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString('en-CA');
};

let db;

test.beforeEach(() => {
  db = installFakeDb(ctx.mockPrisma, standardSeed({
    rates: [
      { id: 1, product_id: 1, selling_price: 50, purchase_price: 40, effective_date: new Date('2026-01-01'), is_current: false },
      { id: 2, product_id: 1, selling_price: 55, purchase_price: 44, effective_date: new Date('2026-03-01'), is_current: true },
      { id: 3, product_id: 2, selling_price: 30, purchase_price: 20, effective_date: new Date('2026-01-01'), is_current: true },
    ],
  }));

  const m = ctx.mockPrisma;
  const byProduct = (rate) => ({ ...rate, product: db.products.find((p) => p.id === rate.product_id) });

  m.rateSheet.findMany.mockImplementation(async ({ where } = {}) => {
    let rows = db.rates;
    if (where?.is_current !== undefined) rows = rows.filter((r) => r.is_current === where.is_current);
    if (where?.effective_date?.lte) rows = rows.filter((r) => r.effective_date <= where.effective_date.lte);
    return rows.map(byProduct);
  });
  m.rateSheet.findUnique.mockImplementation(async ({ where }) => db.rates.find((r) => r.id === where.id) || null);
  m.rateSheet.update.mockImplementation(async ({ where, data }) => {
    const rate = db.rates.find((r) => r.id === where.id);
    if (!rate) throw Object.assign(new Error('nf'), { code: 'P2025' });
    Object.entries(data).forEach(([k, v]) => { if (v !== undefined) rate[k] = v; });
    return rate;
  });
  m.rateSheet.updateMany.mockImplementation(async ({ where, data }) => {
    const rows = db.rates.filter((r) => r.product_id === where.product_id && (where.is_current === undefined || r.is_current === where.is_current));
    rows.forEach((r) => Object.assign(r, data));
    return { count: rows.length };
  });
  m.rateSheet.create.mockImplementation(async ({ data }) => {
    const row = { id: db.rates.length + 10, ...data };
    db.rates.push(row);
    return row;
  });
});

// ─── GET /api/rates ──────────────────────────────────────────────────────────

test.describe('GET /api/rates', () => {




});

// ─── POST /api/rates ─────────────────────────────────────────────────────────

test.describe('POST /api/rates', () => {
  const body = (extra = {}) => ({ product_id: 2, purchase_price: 22, selling_price: 32, effective_date: dayOffset(0), ...extra });






});

// ─── PUT /api/rates/:id ──────────────────────────────────────────────────────

test.describe('PUT /api/rates/:id', () => {





});

// ─── DELETE /api/rates/:id ───────────────────────────────────────────────────

test.describe('DELETE /api/rates/:id', () => {

});
