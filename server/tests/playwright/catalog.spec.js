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

});

test.describe('PATCH /api/products/reorder', () => {

});

// ─── Categories ───────────────────────────────────────────────────────────────

test.describe('GET /api/categories', () => {
});

test.describe('PATCH /api/categories/reorder', () => {

});
