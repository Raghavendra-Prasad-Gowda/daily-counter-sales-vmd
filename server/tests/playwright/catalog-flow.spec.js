'use strict';

/**
 * Catalog — behavioural tests for products and categories on in-memory tables:
 * atomic create-with-default-rate, ordering, soft delete and the cascade of
 * deactivation from category → products → rates.
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');
const { installFakeDb, standardSeed } = require('../helpers/fake-db');

const { test, ctx, makeAdminToken, makeSalespersonToken } = setupSuite();

const adminAuth = () => ({ Authorization: `Bearer ${makeAdminToken()}` });
const salesAuth = () => ({ Authorization: `Bearer ${makeSalespersonToken()}` });

let db;

const dup = () => Object.assign(new Error('dup'), { code: 'P2002' });
const notFound = () => Object.assign(new Error('nf'), { code: 'P2025' });

test.beforeEach(() => {
  db = installFakeDb(ctx.mockPrisma, standardSeed({
    categories: [
      { id: 1, name: 'Milk', description: null, is_active: true, display_order: 1 },
      { id: 2, name: 'Curd', description: 'Set curd', is_active: true, display_order: 2 },
    ],
    products: [
      { id: 1, name: 'Toned Milk', type: 'Toned', unit: 'pkt', category_id: 1, display_order: 1, is_active: true },
      { id: 2, name: 'Full Cream', type: 'FCM', unit: 'pkt', category_id: 1, display_order: 2, is_active: true },
      { id: 3, name: 'Curd Cup', type: 'Curd', unit: 'cup', category_id: 2, display_order: 1, is_active: true },
      { id: 4, name: 'Old Item', type: null, unit: 'pkt', category_id: 2, display_order: 2, is_active: false },
    ],
    rates: [
      { id: 1, product_id: 1, selling_price: 50, purchase_price: 40, effective_date: new Date('2026-01-01'), is_current: true },
      { id: 2, product_id: 2, selling_price: 60, purchase_price: 48, effective_date: new Date('2026-01-01'), is_current: true },
      { id: 3, product_id: 3, selling_price: 20, purchase_price: 15, effective_date: new Date('2026-01-01'), is_current: true },
    ],
  }));
  const m = ctx.mockPrisma;
  const withCategory = (p) => ({ ...p, category: db.categories.find((c) => c.id === p.category_id) || null });

  // categories
  m.category.findMany.mockImplementation(async ({ where = {} } = {}) => {
    const rows = db.categories.filter((c) => where.is_active === undefined || c.is_active === where.is_active)
      .sort((a, b) => a.display_order - b.display_order);
    return rows.map((c) => ({ ...c, _count: { products: db.products.filter((p) => p.category_id === c.id).length } }));
  });
  m.category.findUnique.mockImplementation(async ({ where }) => {
    const c = db.categories.find((x) => x.id === where.id);
    return c ? { ...c } : null; // a copy, like a real query result
  });
  m.category.aggregate.mockImplementation(async () => ({ _max: { display_order: Math.max(0, ...db.categories.map((c) => c.display_order)) } }));
  m.category.create.mockImplementation(async ({ data }) => {
    if (db.categories.some((c) => c.name === data.name)) throw dup();
    const row = { id: 50 + db.categories.length, ...data };
    db.categories.push(row);
    return row;
  });
  m.category.update.mockImplementation(async ({ where, data }) => {
    const c = db.categories.find((x) => x.id === where.id);
    if (!c) throw notFound();
    if (data.name && db.categories.some((x) => x.name === data.name && x.id !== c.id)) throw dup();
    Object.entries(data).forEach(([k, v]) => { if (v !== undefined) c[k] = v; });
    return c;
  });

  // products
  m.product.findMany.mockImplementation(async ({ where = {} } = {}) =>
    db.products.filter((p) => (where.is_active === undefined || p.is_active === where.is_active)
      && (where.category_id === undefined || p.category_id === where.category_id))
      .map((p) => ({ id: p.id, ...p }))
      .sort((a, b) => ((db.categories.find((c) => c.id === a.category_id)?.display_order ?? 999) - (db.categories.find((c) => c.id === b.category_id)?.display_order ?? 999)) || a.display_order - b.display_order)
      .map(withCategory));
  m.product.findUnique.mockImplementation(async ({ where }) => {
    const p = db.products.find((x) => x.id === where.id);
    return p ? { ...p } : null;
  });
  m.product.updateMany.mockImplementation(async ({ where, data }) => {
    const rows = db.products.filter((p) => p.category_id === where.category_id);
    rows.forEach((p) => Object.assign(p, data));
    return { count: rows.length };
  });
  m.product.aggregate.mockImplementation(async ({ where }) => ({
    _max: { display_order: Math.max(0, ...db.products.filter((p) => p.category_id === where.category_id).map((p) => p.display_order)) || null },
  }));
  m.product.create.mockImplementation(async ({ data }) => {
    if (db.products.some((p) => p.name === data.name)) throw dup();
    const row = { id: 60 + db.products.length, is_active: true, ...data };
    db.products.push(row);
    return withCategory(row);
  });
  m.product.update.mockImplementation(async ({ where, data }) => {
    const p = db.products.find((x) => x.id === where.id);
    if (!p) throw notFound();
    Object.entries(data).forEach(([k, v]) => { if (v !== undefined) p[k] = v; });
    return withCategory(p);
  });

  // rates
  m.rateSheet.create.mockImplementation(async ({ data }) => {
    const row = { id: 70 + db.rates.length, ...data };
    db.rates.push(row);
    return row;
  });
  m.rateSheet.updateMany.mockImplementation(async ({ where, data }) => {
    const ids = where.product_id?.in ?? [where.product_id];
    const rows = db.rates.filter((r) => ids.includes(r.product_id));
    rows.forEach((r) => Object.assign(r, data));
    return { count: rows.length };
  });
});

const actions = () => db.auditLogs.map((a) => a.action);

// ─── Categories ──────────────────────────────────────────────────────────────

test.describe('categories', () => {









});

// ─── Products ────────────────────────────────────────────────────────────────

test.describe('products', () => {










});
