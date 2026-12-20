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

});

test.describe('GET /api/products/:id', () => {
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







  // Known gap (see audit): products created without a type have type = null, and the admin UI sends that null back
  // when editing; the schema (z.string().optional()) rejects null, so such products cannot be edited from the UI.

});

test.describe('DELETE /api/products/:id', () => {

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

});

// ─── Categories ───────────────────────────────────────────────────────────────

test.describe('GET /api/categories', () => {
});

test.describe('POST /api/categories', () => {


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

});
