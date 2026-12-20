'use strict';

/**
 * Rates business-logic tests (/api/rates)
 *
 * Covers historical lookup (?date=), purchase-price redaction for non-admins,
 * the immutable-history rules on create/update, audit records and validation.
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');
const { bearer, recorder } = require('../helpers/fixtures');

const { test, ctx, makeAdminToken, makeSuperAdminToken, makeSalespersonToken } = setupSuite();

const row = (id, product_id, effective, extra = {}) => ({
  id,
  product_id,
  selling_price: '50.00',
  purchase_price: '40.00',
  effective_date: new Date(effective),
  is_current: false,
  product: { id: product_id, name: `P${product_id}`, category: null },
  ...extra,
});

test.beforeEach(() => {
  ctx.mockPrisma.product.findUnique.mockResolvedValue({ id: 1, name: 'Milk' });
});

// ─── GET ──────────────────────────────────────────────────────────────────────

test.describe('GET /api/rates — current rates', () => {

});

test.describe('GET /api/rates?date= — historical lookup', () => {


});

// ─── POST ─────────────────────────────────────────────────────────────────────

test.describe('POST /api/rates — creation rules', () => {
  let txOps;
  let audit;

  test.beforeEach(() => {
    txOps = { updateMany: recorder(async () => ({ count: 1 })), create: recorder(async ({ data }) => ({ id: 77, ...data })) };
    audit = recorder();
    ctx.mockPrisma.auditLog.create.mockImplementation(audit);
    ctx.mockPrisma.$transaction.mockImplementation(async (cb) => cb({ rateSheet: txOps }));
  });

  const post = (request, data, token = makeAdminToken()) =>
    request.post('/api/rates', { headers: bearer(token), data });







  test('a transaction failure leaves the old rate untouched and returns 500', async ({ request }) => {
    ctx.mockPrisma.$transaction.mockRejectedValue(new Error('deadlock'));
    const res = await post(request, { product_id: 1, purchase_price: 1, selling_price: 2, effective_date: '2099-01-01' });
    expect(res.status()).toBe(500);
    expect(audit.calls).toHaveLength(0);
  });
});

// ─── PUT ──────────────────────────────────────────────────────────────────────

test.describe('PUT /api/rates/:id — update rules', () => {
  const existing = {
    id: 1, product_id: 1, purchase_price: '40.00', selling_price: '50.00',
    effective_date: new Date('2099-01-01T00:00:00Z'), is_current: true,
  };
  let txOps;
  let audit;

  test.beforeEach(() => {
    ctx.mockPrisma.rateSheet.findUnique.mockResolvedValue(existing);
    txOps = { updateMany: recorder(async () => ({ count: 1 })), create: recorder(async ({ data }) => ({ id: 88, ...data })) };
    audit = recorder();
    ctx.mockPrisma.auditLog.create.mockImplementation(audit);
    ctx.mockPrisma.$transaction.mockImplementation(async (cb) => cb({ rateSheet: txOps }));
  });

  const put = (request, id, data, token = makeAdminToken()) =>
    request.put(`/api/rates/${id}`, { headers: bearer(token), data });





  test('returns 404 when the row disappears between read and update (P2025)', async ({ request }) => {
    ctx.mockPrisma.rateSheet.update.mockRejectedValue(Object.assign(new Error('x'), { code: 'P2025' }));
    const res = await put(request, 1, { selling_price: 60 });
    expect(res.status()).toBe(404);
  });

  test('re-throws unexpected update errors as 500', async ({ request }) => {
    ctx.mockPrisma.rateSheet.update.mockRejectedValue(new Error('boom'));
    const res = await put(request, 1, { selling_price: 60 });
    expect(res.status()).toBe(500);
  });

});

// ─── DELETE ───────────────────────────────────────────────────────────────────

test.describe('DELETE /api/rates/:id', () => {

  test('re-throws unexpected errors as 500 and rejects bad ids', async ({ request }) => {
    ctx.mockPrisma.rateSheet.update.mockRejectedValue(new Error('boom'));
    expect((await request.delete('/api/rates/3', { headers: bearer(makeAdminToken()) })).status()).toBe(500);
    expect((await request.delete('/api/rates/xyz', { headers: bearer(makeAdminToken()) })).status()).toBe(400);
  });
});
