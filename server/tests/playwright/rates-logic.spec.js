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

// "Past" is judged by India's date, not the server's (UTC) clock. 2025-03-09 19:00 UTC is 00:30 IST on the
// 10th: the 9th is already yesterday in India though it is still today in UTC. Needs a frozen clock.
test.describe('backdating is judged by the date in India', () => {
  const RealDate = Date;
  const withNow = async (iso, fn) => {
    const fixed = new RealDate(iso).getTime();
    class FrozenDate extends RealDate {
      constructor(...args) { if (args.length === 0) super(fixed); else super(...args); }
      static now() { return fixed; }
    }
    global.Date = FrozenDate;
    try { return await fn(); } finally { global.Date = RealDate; }
  };
  const JUST_AFTER_MIDNIGHT_IST = '2025-03-09T19:00:00Z';
  const PAST_MESSAGE = 'Only super administrators can set effective dates in the past';

  test('POST /api/rates: an admin cannot date a rate yesterday (India) while UTC is still on that day', async ({ request }) => {
    const token = makeAdminToken();
    ctx.mockPrisma.product.findUnique.mockResolvedValue({ id: 1, name: 'Milk' });
    const res = await withNow(JUST_AFTER_MIDNIGHT_IST, () => request.post('/api/rates', {
      headers: bearer(token),
      data: { product_id: 1, purchase_price: 1, selling_price: 2, effective_date: '2025-03-09' },
    }));
    expect(res.status()).toBe(403);
    expect((await res.json()).message).toBe(PAST_MESSAGE);
  });

  test('PUT /api/rates/:id: moving a rate to yesterday (India) is refused the same way', async ({ request }) => {
    const token = makeAdminToken();
    ctx.mockPrisma.rateSheet.findUnique.mockResolvedValue({
      id: 5, product_id: 1, purchase_price: 1, selling_price: 2, effective_date: new Date('2025-03-12T00:00:00Z'), is_current: true,
    });
    const res = await withNow(JUST_AFTER_MIDNIGHT_IST, () => request.put('/api/rates/5', {
      headers: bearer(token),
      data: { effective_date: '2025-03-09' },
    }));
    expect(res.status()).toBe(403);
    expect((await res.json()).message).toBe(PAST_MESSAGE);
  });
});

test('POST /api/rates: a price too large for the column is a 400, not a database error', async ({ request }) => {
  const res = await request.post('/api/rates', {
    headers: bearer(makeAdminToken()), data: { product_id: 1, purchase_price: 1, selling_price: 100000000, effective_date: '2099-01-01' },
  });
  expect(res.status()).toBe(400);
  expect(JSON.stringify(await res.json())).toContain('Selling price is too large');
});
