'use strict';

/**
 * Product creation is atomic: the product and its zero-price current rate are written in one transaction.
 * A live test cannot see the transaction boundary; endpoint behaviour lives in automation-api (catalog*.spec.ts).
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');
const { bearer, recorder } = require('../helpers/fixtures');

const { test, ctx, makeAdminToken } = setupSuite();

test('POST /api/products creates the product and a zero-price current rate in one transaction', async ({ request }) => {
  const audit = recorder();
  ctx.mockPrisma.auditLog.create.mockImplementation(audit);
  ctx.mockPrisma.category.findUnique.mockResolvedValue({ id: 2 });
  const aggregate = recorder(async () => ({ _max: { display_order: 4 } }));
  ctx.mockPrisma.product.aggregate.mockImplementation(aggregate);
  const txProduct = recorder(async ({ data }) => ({ id: 11, category: { name: 'Milk' }, ...data }));
  const txRate = recorder(async () => ({}));
  let txOpts;
  ctx.mockPrisma.$transaction.mockImplementation(async (cb, opts) => {
    txOpts = opts;
    return cb({ product: { create: txProduct }, rateSheet: { create: txRate } });
  });

  const res = await request.post('/api/products', {
    headers: bearer(makeAdminToken()), data: { name: 'Toned Milk', unit: 'pkt', type: 'Toned', category_id: 2 },
  });
  expect(res.status()).toBe(201);
  expect(txOpts).toEqual({ timeout: 30000 });

  expect(aggregate.calls[0][0].where).toEqual({ category_id: 2 });
  expect(txProduct.calls[0][0].data).toEqual({ name: 'Toned Milk', category_id: 2, type: 'Toned', unit: 'pkt', display_order: 5 });

  const rate = txRate.calls[0][0].data;
  expect(rate).toMatchObject({ product_id: 11, purchase_price: '0.00', selling_price: '0.00', is_current: true });
  expect(rate.effective_date.getHours()).toBe(0);

  expect(audit.calls[0][0].data).toMatchObject({ action: 'PRODUCT_CREATED', table_name: 'products', record_id: 11 });
});
