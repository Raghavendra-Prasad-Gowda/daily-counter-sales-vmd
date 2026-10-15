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
  test('GET lists categories in display order with product counts; ?active=true hides archived', async ({ request }) => {
    db.categories.push({ id: 3, name: 'Old', description: null, is_active: false, display_order: 3 });
    const all = await (await request.get('/api/categories', { headers: salesAuth() })).json();
    expect(all.map((c) => c.name)).toEqual(['Milk', 'Curd', 'Old']);
    expect(all[0]._count.products).toBe(2);

    const active = await (await request.get('/api/categories?active=true', { headers: salesAuth() })).json();
    expect(active.map((c) => c.name)).toEqual(['Milk', 'Curd']);
  });

  test('POST creates at the end of the order and audits', async ({ request }) => {
    const res = await request.post('/api/categories', { headers: adminAuth(), data: { name: 'Ghee', description: 'Pure' } });
    expect(res.status()).toBe(201);
    expect(await res.json()).toMatchObject({ name: 'Ghee', display_order: 3, is_active: true });
    expect(actions()).toContain('CATEGORY_CREATED');
  });

  test('POST rejects a duplicate name and invalid input', async ({ request }) => {
    expect((await request.post('/api/categories', { headers: adminAuth(), data: { name: 'Milk' } })).status()).toBe(400);
    expect((await request.post('/api/categories', { headers: adminAuth(), data: {} })).status()).toBe(400);
    expect((await request.post('/api/categories', { headers: adminAuth(), data: { name: 'x'.repeat(256) } })).status()).toBe(400);
    expect((await request.post('/api/categories', { headers: adminAuth(), data: { name: 'ok', description: 'x'.repeat(501) } })).status()).toBe(400);
  });

  test('PUT edits name/description and audits before/after', async ({ request }) => {
    const res = await request.put('/api/categories/2', { headers: adminAuth(), data: { name: 'Curd & Dahi', description: 'New' } });
    expect(res.status()).toBe(200);
    expect(db.categories.find((c) => c.id === 2)).toMatchObject({ name: 'Curd & Dahi', description: 'New' });
    const log = db.auditLogs.find((a) => a.action === 'CATEGORY_UPDATED');
    expect(JSON.parse(log.old_values).name).toBe('Curd');
  });

  test('PUT is_active=false cascades: products inactive, their rates no longer current', async ({ request }) => {
    const res = await request.put('/api/categories/1', { headers: adminAuth(), data: { is_active: false } });
    expect(res.status()).toBe(200);
    expect(db.products.filter((p) => p.category_id === 1).every((p) => p.is_active === false)).toBe(true);
    expect(db.rates.filter((r) => [1, 2].includes(r.product_id)).every((r) => r.is_current === false)).toBe(true);
    expect(db.rates.find((r) => r.product_id === 3).is_current).toBe(true); // other category untouched
  });

  test('PUT without is_active=false does not cascade', async ({ request }) => {
    await request.put('/api/categories/1', { headers: adminAuth(), data: { description: 'x' } });
    expect(db.products.find((p) => p.id === 1).is_active).toBe(true);
  });

  test('PUT duplicate name → 400, unknown id → 404, bad id → 400', async ({ request }) => {
    expect((await request.put('/api/categories/2', { headers: adminAuth(), data: { name: 'Milk' } })).status()).toBe(400);
    expect((await request.put('/api/categories/99', { headers: adminAuth(), data: { name: 'Z' } })).status()).toBe(404);
    expect((await request.put('/api/categories/abc', { headers: adminAuth(), data: { name: 'Z' } })).status()).toBe(400);
  });

  test('DELETE archives the category and cascades like a deactivation', async ({ request }) => {
    const res = await request.delete('/api/categories/1', { headers: adminAuth() });
    expect(res.status()).toBe(200);
    expect(db.categories.find((c) => c.id === 1).is_active).toBe(false);
    expect(db.categories).toHaveLength(2); // soft delete
    expect(db.products.filter((p) => p.category_id === 1).every((p) => !p.is_active)).toBe(true);
    expect(actions()).toContain('CATEGORY_DELETED');
  });

  test('DELETE unknown → 404, bad id → 400', async ({ request }) => {
    expect((await request.delete('/api/categories/99', { headers: adminAuth() })).status()).toBe(404);
    expect((await request.delete('/api/categories/abc', { headers: adminAuth() })).status()).toBe(400);
  });

  test('PATCH /reorder applies the new order and audits; validates payload', async ({ request }) => {
    const res = await request.patch('/api/categories/reorder', {
      headers: adminAuth(),
      data: { categoryOrders: [{ id: 1, display_order: 2 }, { id: 2, display_order: 1 }] },
    });
    expect(res.status()).toBe(200);
    expect(db.categories.find((c) => c.id === 1).display_order).toBe(2);
    expect(db.categories.find((c) => c.id === 2).display_order).toBe(1);
    expect(actions()).toContain('CATEGORY_REORDERED');

    expect((await request.patch('/api/categories/reorder', { headers: adminAuth(), data: { categoryOrders: [] } })).status()).toBe(400);
    expect((await request.patch('/api/categories/reorder', { headers: adminAuth(), data: { categoryOrders: [{ id: 1, display_order: -1 }] } })).status()).toBe(400);
    expect((await request.patch('/api/categories/reorder', { headers: adminAuth(), data: {} })).status()).toBe(400);
  });
});

// ─── Products ────────────────────────────────────────────────────────────────

test.describe('products', () => {
  test('GET lists only active products by default; ?active=all includes archived', async ({ request }) => {
    const active = await (await request.get('/api/products', { headers: salesAuth() })).json();
    expect(active.map((p) => p.id)).toEqual([1, 2, 3]);
    expect(active[0].category.name).toBe('Milk');

    const all = await (await request.get('/api/products?active=all', { headers: salesAuth() })).json();
    expect(all.map((p) => p.id)).toEqual([1, 2, 3, 4]);
  });

  test('GET /:id returns the product; 404 unknown; 400 bad id', async ({ request }) => {
    const res = await request.get('/api/products/3', { headers: salesAuth() });
    expect(res.status()).toBe(200);
    expect((await res.json()).name).toBe('Curd Cup');
    expect((await request.get('/api/products/99', { headers: salesAuth() })).status()).toBe(404);
    expect((await request.get('/api/products/abc', { headers: salesAuth() })).status()).toBe(400);
  });

  test('POST creates the product with a zero default rate and the next display order', async ({ request }) => {
    const res = await request.post('/api/products', { headers: adminAuth(), data: { name: 'Buttermilk', type: 'BM', unit: 'pkt', category_id: 1 } });
    expect(res.status()).toBe(201);
    const product = await res.json();
    expect(product).toMatchObject({ name: 'Buttermilk', display_order: 3, category_id: 1 });

    const rate = db.rates.find((r) => r.product_id === product.id);
    expect(rate).toMatchObject({ purchase_price: '0.00', selling_price: '0.00', is_current: true });
    expect(actions()).toContain('PRODUCT_CREATED');
  });

  test('POST without a category starts its own ordering', async ({ request }) => {
    const res = await request.post('/api/products', { headers: adminAuth(), data: { name: 'Loose', unit: 'kg' } });
    expect(res.status()).toBe(201);
    expect((await res.json()).display_order).toBe(1);
  });

  test('POST duplicate name → 400, invalid body → 400', async ({ request }) => {
    expect((await request.post('/api/products', { headers: adminAuth(), data: { name: 'Toned Milk', unit: 'pkt' } })).status()).toBe(400);
    expect((await request.post('/api/products', { headers: adminAuth(), data: { name: 'No Unit' } })).status()).toBe(400);
    expect((await request.post('/api/products', { headers: adminAuth(), data: { unit: 'pkt' } })).status()).toBe(400);
    expect((await request.post('/api/products', { headers: adminAuth(), data: { name: 'X', unit: 'pkt', category_id: -1 } })).status()).toBe(400);
  });

  test('PUT edits fields and category (including clearing it)', async ({ request }) => {
    const res = await request.put('/api/products/1', { headers: adminAuth(), data: { name: 'Toned Milk 1L', unit: 'ltr', category_id: 2 } });
    expect(res.status()).toBe(200);
    expect(db.products.find((p) => p.id === 1)).toMatchObject({ name: 'Toned Milk 1L', unit: 'ltr', category_id: 2 });

    await request.put('/api/products/1', { headers: adminAuth(), data: { category_id: null } });
    expect(db.products.find((p) => p.id === 1).category_id).toBeNull();
    expect(actions()).toContain('PRODUCT_UPDATED');
  });

  test('PUT is_active=false retires the product rates in the same transaction', async ({ request }) => {
    await request.put('/api/products/1', { headers: adminAuth(), data: { is_active: false } });
    expect(db.products.find((p) => p.id === 1).is_active).toBe(false);
    expect(db.rates.find((r) => r.product_id === 1).is_current).toBe(false);
    expect(db.rates.find((r) => r.product_id === 2).is_current).toBe(true);
  });

  test('PUT unknown → 404, bad id → 400, invalid body → 400', async ({ request }) => {
    expect((await request.put('/api/products/99', { headers: adminAuth(), data: { name: 'x' } })).status()).toBe(404);
    expect((await request.put('/api/products/abc', { headers: adminAuth(), data: { name: 'x' } })).status()).toBe(400);
    expect((await request.put('/api/products/1', { headers: adminAuth(), data: { name: '' } })).status()).toBe(400);
  });

  test('DELETE archives the product and its rates (soft delete)', async ({ request }) => {
    const res = await request.delete('/api/products/1', { headers: adminAuth() });
    expect(res.status()).toBe(200);
    expect((await res.json()).message).toMatch(/archived/i);
    expect(db.products.find((p) => p.id === 1)).toMatchObject({ is_active: false });
    expect(db.rates.find((r) => r.product_id === 1).is_current).toBe(false);
    expect(db.products).toHaveLength(4);
    expect(actions()).toContain('PRODUCT_DELETED');
  });

  test('DELETE unknown → 404, bad id → 400', async ({ request }) => {
    expect((await request.delete('/api/products/99', { headers: adminAuth() })).status()).toBe(404);
    expect((await request.delete('/api/products/abc', { headers: adminAuth() })).status()).toBe(400);
  });

  test('PATCH /reorder applies the order and audits; validates payload', async ({ request }) => {
    const res = await request.patch('/api/products/reorder', {
      headers: adminAuth(),
      data: { productOrders: [{ id: 1, display_order: 2 }, { id: 2, display_order: 1 }] },
    });
    expect(res.status()).toBe(200);
    expect(db.products.find((p) => p.id === 1).display_order).toBe(2);
    expect(actions()).toContain('PRODUCT_REORDERED');
    expect((await request.patch('/api/products/reorder', { headers: adminAuth(), data: { productOrders: [] } })).status()).toBe(400);
    expect((await request.patch('/api/products/reorder', { headers: adminAuth(), data: { productOrders: [{ id: 'x', display_order: 1 }] } })).status()).toBe(400);
  });
});
