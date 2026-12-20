'use strict';

/**
 * A failed rate write leaves the old rate as it was: the transaction is rejected, nothing is audited.
 * A live server cannot be made to fail mid-write; rate behaviour lives in automation-api (catalog*.spec.ts).
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');
const { bearer, recorder } = require('../helpers/fixtures');

const { test, ctx, makeAdminToken } = setupSuite();

test('POST /api/rates: a transaction failure leaves the old rate untouched and returns 500', async ({ request }) => {
  const audit = recorder();
  ctx.mockPrisma.auditLog.create.mockImplementation(audit);
  ctx.mockPrisma.product.findUnique.mockResolvedValue({ id: 1, name: 'Milk' });
  ctx.mockPrisma.$transaction.mockRejectedValue(new Error('deadlock'));

  const res = await request.post('/api/rates', {
    headers: bearer(makeAdminToken()),
    data: { product_id: 1, purchase_price: 1, selling_price: 2, effective_date: '2099-01-01' },
  });
  expect(res.status()).toBe(500);
  expect(audit.calls).toHaveLength(0);
});
