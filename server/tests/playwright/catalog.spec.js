'use strict';

/**
 * Products + categories behaviour tests: what gets written, cascades,
 * ordering, audit records and error mapping.
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');
const { bearer, recorder } = require('../helpers/fixtures');

const { test, ctx, makeAdminToken, makeSalespersonToken } = setupSuite();

let audit;
test.beforeEach(() => {
  audit = recorder();
  ctx.mockPrisma.auditLog.create.mockImplementation(audit);
});
const admin = () => ({ headers: bearer(makeAdminToken()) });
const auditData = (i = 0) => audit.calls[i][0].data;
const prismaErr = (code) => Object.assign(new Error(code), { code });

// ─── Products ─────────────────────────────────────────────────────────────────

test.describe('GET /api/products', () => {
  test('returns only active products by default, ordered by category then product', async ({ request }) => {
    const finder = recorder(async () => [{ id: 1 }]);
    ctx.mockPrisma.product.findMany.mockImplementation(finder);
    const res = await request.get('/api/products', { headers: bearer(makeSalespersonToken()) });
    expect(await res.json()).toEqual([{ id: 1 }]);
    const q = finder.calls[0][0];
    expect(q.where).toEqual({ is_active: true });
    expect(q.orderBy).toEqual([{ category: { display_order: 'asc' } }, { display_order: 'asc' }]);
  });

  test('?active=all includes archived products; any other value still filters', async ({ request }) => {
    const finder = recorder(async () => []);
    ctx.mockPrisma.product.findMany.mockImplementation(finder);
    await request.get('/api/products?active=all', admin());
    await request.get('/api/products?active=true', admin());
    expect(finder.calls[0][0].where).toEqual({});
    expect(finder.calls[1][0].where).toEqual({ is_active: true });
  });
});

test.describe('GET /api/products/:id', () => {
  test('returns the product, 404 when missing, 400 for a bad id', async ({ request }) => {
    ctx.mockPrisma.product.findUnique.mockResolvedValue({ id: 4, name: 'Ghee' });
    const ok = await request.get('/api/products/4', admin());
    expect(await ok.json()).toEqual({ id: 4, name: 'Ghee' });

    ctx.mockPrisma.product.findUnique.mockResolvedValue(null);
    expect((await request.get('/api/products/4', admin())).status()).toBe(404);
    expect((await request.get('/api/products/four', admin())).status()).toBe(400);
  });
});

test.describe('POST /api/products', () => {
  let txProduct;
  let txRate;
  let aggregate;
  test.beforeEach(() => {
    aggregate = recorder(async () => ({ _max: { display_order: 4 } }));
    ctx.mockPrisma.product.aggregate.mockImplementation(aggregate);
    txProduct = recorder(async ({ data }) => ({ id: 11, category: { name: 'Milk' }, ...data }));
    txRate = recorder(async () => ({}));
    ctx.mockPrisma.$transaction.mockImplementation(async (cb, opts) => {
      txOpts = opts;
      return cb({ product: { create: txProduct }, rateSheet: { create: txRate } });
    });
  });
  let txOpts;

  test('creates the product and a zero-price current rate in one transaction', async ({ request }) => {
    const res = await request.post('/api/products', {
      ...admin(), data: { name: 'Toned Milk', unit: 'pkt', type: 'Toned', category_id: 2 },
    });
    expect(res.status()).toBe(201);
    expect(txOpts).toEqual({ timeout: 30000 });

    expect(aggregate.calls[0][0].where).toEqual({ category_id: 2 });
    expect(txProduct.calls[0][0].data).toEqual({ name: 'Toned Milk', category_id: 2, type: 'Toned', unit: 'pkt', display_order: 5 });

    const rate = txRate.calls[0][0].data;
    expect(rate).toMatchObject({ product_id: 11, purchase_price: '0.00', selling_price: '0.00', is_current: true });
    expect(rate.effective_date.getHours()).toBe(0);

    expect(auditData()).toMatchObject({ action: 'PRODUCT_CREATED', table_name: 'products', record_id: 11 });
  });

  test('uncategorised products start at display_order 1', async ({ request }) => {
    aggregate = recorder(async () => ({ _max: { display_order: null } }));
    ctx.mockPrisma.product.aggregate.mockImplementation(aggregate);
    await request.post('/api/products', { ...admin(), data: { name: 'Loose', unit: 'kg' } });
    expect(aggregate.calls[0][0].where).toEqual({ category_id: null });
    expect(txProduct.calls[0][0].data).toMatchObject({ category_id: null, display_order: 1 });
  });

  test('duplicate name (P2002) → 400 with a friendly message and no audit', async ({ request }) => {
    ctx.mockPrisma.$transaction.mockRejectedValue(prismaErr('P2002'));
    const res = await request.post('/api/products', { ...admin(), data: { name: 'Dup', unit: 'kg' } });
    expect(res.status()).toBe(400);
    expect((await res.json()).message).toMatch(/already exists/i);
    expect(audit.calls).toHaveLength(0);
  });

  test('unexpected failures are 500s', async ({ request }) => {
    ctx.mockPrisma.$transaction.mockRejectedValue(new Error('db down'));
    expect((await request.post('/api/products', { ...admin(), data: { name: 'X', unit: 'kg' } })).status()).toBe(500);
  });

  test('validation: name/unit required, lengths bounded; salespeople forbidden', async ({ request }) => {
    for (const data of [{}, { name: 'x' }, { unit: 'kg' }, { name: '', unit: 'kg' }, { name: 'x'.repeat(256), unit: 'kg' }]) {
      expect((await request.post('/api/products', { ...admin(), data })).status()).toBe(400);
    }
    const res = await request.post('/api/products', { headers: bearer(makeSalespersonToken()), data: { name: 'x', unit: 'kg' } });
    expect(res.status()).toBe(403);
  });
});

test.describe('PUT /api/products/:id', () => {
  let txOps;
  test.beforeEach(() => {
    ctx.mockPrisma.product.findUnique.mockResolvedValue({ name: 'Old', type: null, unit: 'kg', category_id: 1, is_active: true });
    txOps = {
      product: { update: recorder(async ({ data }) => ({ id: 3, name: 'Old', type: null, unit: 'kg', category_id: 1, is_active: true, ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)) })) },
      rateSheet: { updateMany: recorder(async () => ({ count: 1 })) },
    };
    ctx.mockPrisma.$transaction.mockImplementation(async (cb) => cb(txOps));
  });
  const put = (request, data, id = 3) => request.put(`/api/products/${id}`, { ...admin(), data });

  test('a plain edit does not touch rates and audits old/new values', async ({ request }) => {
    const res = await put(request, { name: 'New' });
    expect(res.status()).toBe(200);
    expect(txOps.rateSheet.updateMany.calls).toHaveLength(0);
    expect(JSON.parse(auditData().old_values)).toMatchObject({ name: 'Old' });
    expect(JSON.parse(auditData().new_values)).toMatchObject({ name: 'New' });
  });

  test('deactivating retires every rate of the product in the same transaction', async ({ request }) => {
    await put(request, { is_active: false });
    expect(txOps.rateSheet.updateMany.calls[0][0]).toEqual({ where: { product_id: 3 }, data: { is_current: false } });
  });

  test('reactivating does not touch rates', async ({ request }) => {
    await put(request, { is_active: true });
    expect(txOps.rateSheet.updateMany.calls).toHaveLength(0);
  });

  test('renaming to the name of another active product is 400 and writes nothing', async ({ request }) => {
    const finder = recorder(async () => ({ id: 9 }));
    ctx.mockPrisma.product.findFirst.mockImplementation(finder);
    const res = await put(request, { name: 'Taken' });
    expect(res.status()).toBe(400);
    expect((await res.json()).message).toBe('A product with that name already exists');
    expect(finder.calls[0][0].where).toMatchObject({ is_active: true, id: { not: 3 } });
    expect(txOps.product.update.calls).toHaveLength(0);
  });

  test('the name is only checked when it changes or an inactive product is switched back on', async ({ request }) => {
    const finder = recorder(async () => ({ id: 9 }));
    ctx.mockPrisma.product.findFirst.mockImplementation(finder);
    expect((await put(request, { name: 'Old' })).status()).toBe(200);
    expect((await put(request, { unit: 'kg' })).status()).toBe(200);
    expect(finder.calls).toHaveLength(0);

    ctx.mockPrisma.product.findUnique.mockResolvedValue({ name: 'Old', type: null, unit: 'kg', category_id: 1, is_active: false });
    expect((await put(request, { is_active: true })).status()).toBe(400);
    expect(finder.calls[0][0].where.name).toMatchObject({ equals: 'Old' });
  });

  test('category_id: omitted → unchanged, null → cleared, number → set', async ({ request }) => {
    await put(request, { name: 'a' });
    await put(request, { category_id: null });
    await put(request, { category_id: 7 });
    const cats = txOps.product.update.calls.map(([a]) => a.data.category_id);
    expect(cats).toEqual([undefined, null, 7]);
  });

  // Known gap (see audit): products created without a type have type = null, and the admin UI sends that null back
  // when editing; the schema (z.string().optional()) rejects null, so such products cannot be edited from the UI.
  test.fixme('accepts type: null so a typeless product can be edited', async ({ request }) => {
    const res = await put(request, { name: 'Typeless', type: null, unit: 'Liters' });
    expect(res.status()).toBe(200);
  });

  test('404 when missing (find or P2025 during update); 400 for bad id/body', async ({ request }) => {
    ctx.mockPrisma.product.findUnique.mockResolvedValue(null);
    expect((await put(request, { name: 'a' })).status()).toBe(404);

    ctx.mockPrisma.product.findUnique.mockResolvedValue({ name: 'Old' });
    ctx.mockPrisma.$transaction.mockRejectedValue(prismaErr('P2025'));
    expect((await put(request, { name: 'a' })).status()).toBe(404);

    expect((await put(request, { name: 'a' }, 'abc')).status()).toBe(400);
    expect((await put(request, { is_active: 'no' })).status()).toBe(400);
  });
});

test.describe('DELETE /api/products/:id', () => {
  test('archives (is_active=false) and retires rates atomically; audits', async ({ request }) => {
    ctx.mockPrisma.product.findUnique.mockResolvedValue({ name: 'Ghee', unit: 'kg', category_id: 2 });
    const upd = recorder(async () => ({}));
    const updMany = recorder(async () => ({}));
    ctx.mockPrisma.product.update.mockImplementation(upd);
    ctx.mockPrisma.rateSheet.updateMany.mockImplementation(updMany);
    let batch;
    ctx.mockPrisma.$transaction.mockImplementation(async (ops, opts) => { batch = { ops, opts }; return Promise.all(ops); });

    const res = await request.delete('/api/products/9', admin());
    expect(res.status()).toBe(200);
    expect((await res.json()).message).toMatch(/archived/i);
    expect(batch.ops).toHaveLength(2);
    expect(batch.opts).toEqual({ timeout: 30000 });
    expect(upd.calls[0][0]).toEqual({ where: { id: 9 }, data: { is_active: false } });
    expect(updMany.calls[0][0]).toEqual({ where: { product_id: 9 }, data: { is_current: false } });
    expect(auditData()).toMatchObject({ action: 'PRODUCT_DELETED', record_id: 9 });
  });

  test('404s for unknown products or P2025 mid-transaction; 400 for bad ids', async ({ request }) => {
    ctx.mockPrisma.product.findUnique.mockResolvedValue(null);
    expect((await request.delete('/api/products/9', admin())).status()).toBe(404);
    ctx.mockPrisma.product.findUnique.mockResolvedValue({ name: 'x' });
    ctx.mockPrisma.$transaction.mockRejectedValue(prismaErr('P2025'));
    expect((await request.delete('/api/products/9', admin())).status()).toBe(404);
    ctx.mockPrisma.$transaction.mockRejectedValue(new Error('boom'));
    expect((await request.delete('/api/products/9', admin())).status()).toBe(500);
    expect((await request.delete('/api/products/nine', admin())).status()).toBe(400);
  });
});

test.describe('PATCH /api/products/reorder', () => {
  test('updates every display_order in one transaction and audits the count', async ({ request }) => {
    const upd = recorder(async () => ({}));
    ctx.mockPrisma.product.update.mockImplementation(upd);
    let ops;
    ctx.mockPrisma.$transaction.mockImplementation(async (o) => { ops = o; return Promise.all(o); });

    const res = await request.patch('/api/products/reorder', {
      ...admin(), data: { productOrders: [{ id: 1, display_order: 2 }, { id: 2, display_order: 1 }] },
    });
    expect(res.status()).toBe(200);
    expect(ops).toHaveLength(2);
    expect(upd.calls.map(([a]) => [a.where.id, a.data.display_order])).toEqual([[1, 2], [2, 1]]);
    expect(JSON.parse(auditData().new_values)).toEqual({ affected_count: 2 });
  });

  test('rejects an empty or malformed payload', async ({ request }) => {
    for (const data of [{ productOrders: [] }, { productOrders: [{ id: 1 }] }, {}]) {
      expect((await request.patch('/api/products/reorder', { ...admin(), data })).status()).toBe(400);
    }
  });
});

// ─── Categories ───────────────────────────────────────────────────────────────

test.describe('GET /api/categories', () => {
  test('?active=true filters; default returns everything with product counts', async ({ request }) => {
    const finder = recorder(async () => []);
    ctx.mockPrisma.category.findMany.mockImplementation(finder);
    await request.get('/api/categories', admin());
    await request.get('/api/categories?active=true', admin());
    expect(finder.calls[0][0].where).toEqual({});
    expect(finder.calls[1][0].where).toEqual({ is_active: true });
    expect(finder.calls[0][0].include).toEqual({ _count: { select: { products: true } } });
    expect(finder.calls[0][0].orderBy).toEqual({ display_order: 'asc' });
  });
});

test.describe('POST /api/categories', () => {
  test('appends at max(display_order)+1 and audits', async ({ request }) => {
    ctx.mockPrisma.category.aggregate.mockResolvedValue({ _max: { display_order: 6 } });
    const create = recorder(async ({ data }) => ({ id: 8, ...data }));
    ctx.mockPrisma.category.create.mockImplementation(create);
    const res = await request.post('/api/categories', { ...admin(), data: { name: 'Sweets', description: 'Mithai' } });
    expect(res.status()).toBe(201);
    expect(create.calls[0][0].data).toEqual({ name: 'Sweets', description: 'Mithai', is_active: true, display_order: 7 });
    expect(auditData()).toMatchObject({ action: 'CATEGORY_CREATED', record_id: 8 });
  });

  test('first category gets display_order 1', async ({ request }) => {
    ctx.mockPrisma.category.aggregate.mockResolvedValue({ _max: { display_order: null } });
    const create = recorder(async ({ data }) => ({ id: 1, ...data }));
    ctx.mockPrisma.category.create.mockImplementation(create);
    await request.post('/api/categories', { ...admin(), data: { name: 'First' } });
    expect(create.calls[0][0].data.display_order).toBe(1);
  });

  test('duplicate name → 400; other errors → 500; invalid payloads → 400', async ({ request }) => {
    ctx.mockPrisma.category.aggregate.mockResolvedValue({ _max: { display_order: 0 } });
    ctx.mockPrisma.category.create.mockRejectedValue(prismaErr('P2002'));
    const dup = await request.post('/api/categories', { ...admin(), data: { name: 'Dup' } });
    expect(dup.status()).toBe(400);
    expect((await dup.json()).message).toBe('Category name already exists');

    ctx.mockPrisma.category.create.mockRejectedValue(new Error('boom'));
    expect((await request.post('/api/categories', { ...admin(), data: { name: 'X' } })).status()).toBe(500);

    for (const data of [{}, { name: '' }, { name: 'x', description: 'd'.repeat(501) }]) {
      expect((await request.post('/api/categories', { ...admin(), data })).status()).toBe(400);
    }
  });
});

test.describe('PUT /api/categories/:id', () => {
  let tx;
  test.beforeEach(() => {
    ctx.mockPrisma.category.findUnique.mockResolvedValue({ name: 'Old', description: null, is_active: true });
    tx = {
      category: { update: recorder(async ({ data }) => ({ id: 2, name: 'Old', description: null, is_active: true, ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)) })) },
      product: { findMany: recorder(async () => [{ id: 10 }, { id: 11 }]), updateMany: recorder(async () => ({})) },
      rateSheet: { updateMany: recorder(async () => ({})) },
    };
    ctx.mockPrisma.$transaction.mockImplementation(async (cb) => cb(tx));
  });
  const put = (request, data, id = 2) => request.put(`/api/categories/${id}`, { ...admin(), data });

  test('renaming does not cascade', async ({ request }) => {
    const res = await put(request, { name: 'New' });
    expect(res.status()).toBe(200);
    expect(tx.product.updateMany.calls).toHaveLength(0);
    expect(JSON.parse(auditData().old_values)).toMatchObject({ name: 'Old', is_active: true });
    expect(JSON.parse(auditData().new_values)).toMatchObject({ name: 'New' });
  });

  test('deactivating cascades to products and their rates atomically', async ({ request }) => {
    await put(request, { is_active: false });
    expect(tx.product.updateMany.calls[0][0]).toEqual({ where: { category_id: 2 }, data: { is_active: false } });
    expect(tx.rateSheet.updateMany.calls[0][0]).toEqual({ where: { product_id: { in: [10, 11] } }, data: { is_current: false } });
  });

  test('deactivating an empty category skips the cascade writes', async ({ request }) => {
    tx.product.findMany = recorder(async () => []);
    await put(request, { is_active: false });
    expect(tx.product.updateMany.calls).toHaveLength(0);
    expect(tx.rateSheet.updateMany.calls).toHaveLength(0);
  });

  test('reactivating does not cascade', async ({ request }) => {
    await put(request, { is_active: true });
    expect(tx.product.updateMany.calls).toHaveLength(0);
  });

  test('error mapping: missing → 404, P2002 → 400, P2025 → 404, bad input → 400', async ({ request }) => {
    ctx.mockPrisma.$transaction.mockRejectedValue(prismaErr('P2002'));
    expect((await put(request, { name: 'Dup' })).status()).toBe(400);
    ctx.mockPrisma.$transaction.mockRejectedValue(prismaErr('P2025'));
    expect((await put(request, { name: 'Gone' })).status()).toBe(404);
    ctx.mockPrisma.$transaction.mockRejectedValue(new Error('boom'));
    expect((await put(request, { name: 'Boom' })).status()).toBe(500);
    ctx.mockPrisma.category.findUnique.mockResolvedValue(null);
    expect((await put(request, { name: 'x' })).status()).toBe(404);
    expect((await put(request, { name: 'x' }, 'abc')).status()).toBe(400);
    expect((await put(request, { name: '' })).status()).toBe(400);
  });
});

test.describe('DELETE /api/categories/:id', () => {
  test('soft-deletes the category and cascades to products + rates', async ({ request }) => {
    ctx.mockPrisma.category.findUnique.mockResolvedValue({ name: 'Milk' });
    const tx = {
      category: { update: recorder(async () => ({ id: 2, is_active: false })) },
      product: { findMany: recorder(async () => [{ id: 10 }]), updateMany: recorder(async () => ({})) },
      rateSheet: { updateMany: recorder(async () => ({})) },
    };
    ctx.mockPrisma.$transaction.mockImplementation(async (cb) => cb(tx));

    const res = await request.delete('/api/categories/2', admin());
    expect(res.status()).toBe(200);
    expect(tx.category.update.calls[0][0]).toEqual({ where: { id: 2 }, data: { is_active: false } });
    expect(tx.product.updateMany.calls).toHaveLength(1);
    expect(tx.rateSheet.updateMany.calls[0][0].where).toEqual({ product_id: { in: [10] } });
    expect(auditData()).toMatchObject({ action: 'CATEGORY_DELETED', record_id: 2 });
  });

  test('error mapping', async ({ request }) => {
    ctx.mockPrisma.category.findUnique.mockResolvedValue(null);
    expect((await request.delete('/api/categories/2', admin())).status()).toBe(404);
    ctx.mockPrisma.category.findUnique.mockResolvedValue({ name: 'Milk' });
    ctx.mockPrisma.$transaction.mockRejectedValue(prismaErr('P2025'));
    expect((await request.delete('/api/categories/2', admin())).status()).toBe(404);
    ctx.mockPrisma.$transaction.mockRejectedValue(new Error('boom'));
    expect((await request.delete('/api/categories/2', admin())).status()).toBe(500);
    expect((await request.delete('/api/categories/x', admin())).status()).toBe(400);
  });
});

test.describe('PATCH /api/categories/reorder', () => {
  test('applies all orders in one transaction and audits', async ({ request }) => {
    const upd = recorder(async () => ({}));
    ctx.mockPrisma.category.update.mockImplementation(upd);
    ctx.mockPrisma.$transaction.mockImplementation(async (ops) => Promise.all(ops));
    const res = await request.patch('/api/categories/reorder', {
      ...admin(), data: { categoryOrders: [{ id: 3, display_order: 1 }, { id: 4, display_order: 2 }] },
    });
    expect(res.status()).toBe(200);
    expect(upd.calls.map(([a]) => [a.where.id, a.data.display_order])).toEqual([[3, 1], [4, 2]]);
    expect(JSON.parse(auditData().new_values)).toEqual({ affected_count: 2 });
  });

  test('validates payload and requires admin', async ({ request }) => {
    expect((await request.patch('/api/categories/reorder', { ...admin(), data: { categoryOrders: [] } })).status()).toBe(400);
    expect((await request.patch('/api/categories/reorder', { headers: bearer(makeSalespersonToken()), data: { categoryOrders: [{ id: 1, display_order: 1 }] } })).status()).toBe(403);
  });
});
