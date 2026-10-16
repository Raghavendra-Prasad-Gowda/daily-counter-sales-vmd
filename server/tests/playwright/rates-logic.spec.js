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
  test('admin receives purchase_price and a computed profit', async ({ request }) => {
    const finder = recorder(async () => [row(1, 1, '2025-01-01', { is_current: true })]);
    ctx.mockPrisma.rateSheet.findMany.mockImplementation(finder);

    const res = await request.get('/api/rates', { headers: bearer(makeAdminToken()) });
    const [r] = await res.json();

    expect(r.purchase_price).toBe('40.00');
    expect(r.profit).toBe(10);
    expect(finder.calls[0][0].where).toEqual({ is_current: true });
  });

  test('salesperson never receives purchase_price or profit', async ({ request }) => {
    ctx.mockPrisma.rateSheet.findMany.mockResolvedValue([row(1, 1, '2025-01-01', { is_current: true })]);

    const res = await request.get('/api/rates', { headers: bearer(makeSalespersonToken()) });
    const [r] = await res.json();

    expect(r).not.toHaveProperty('purchase_price');
    expect(r).not.toHaveProperty('profit');
    expect(JSON.stringify(r)).not.toContain('40.00');
    expect(r.selling_price).toBe('50.00');
  });
});

test.describe('GET /api/rates?date= — historical lookup', () => {
  test('returns one rate per product: the latest effective on or before the date', async ({ request }) => {
    const finder = recorder(async () => [
      row(1, 1, '2024-01-01', { selling_price: '40.00' }),
      row(2, 1, '2024-06-01', { selling_price: '45.00' }),
      row(3, 2, '2024-03-01', { selling_price: '70.00' }),
    ]);
    ctx.mockPrisma.rateSheet.findMany.mockImplementation(finder);

    const res = await request.get('/api/rates?date=2024-07-01', { headers: bearer(makeSalespersonToken()) });
    expect(res.status()).toBe(200);
    const rates = await res.json();

    const byProduct = Object.fromEntries(rates.map((r) => [r.product_id, r]));
    expect(Object.keys(byProduct).sort()).toEqual(['1', '2']);
    expect(byProduct[1].selling_price).toBe('45.00');
    expect(byProduct[2].selling_price).toBe('70.00');
    expect(finder.calls[0][0].where.effective_date.lte).toBeTruthy();
  });

  test('same-day tie-break prefers is_current, then the highest id', async ({ request }) => {
    ctx.mockPrisma.rateSheet.findMany.mockResolvedValue([
      row(5, 1, '2024-06-01T10:00:00Z', { selling_price: '1.00', is_current: false }),
      row(4, 1, '2024-06-01T02:00:00Z', { selling_price: '2.00', is_current: true }),
      row(6, 1, '2024-06-01T05:00:00Z', { selling_price: '3.00', is_current: false }),
      row(7, 2, '2024-06-01', { selling_price: '9.00', is_current: false }),
      row(8, 2, '2024-06-01', { selling_price: '8.00', is_current: false }),
    ]);

    const res = await request.get('/api/rates?date=2024-12-01', { headers: bearer(makeAdminToken()) });
    const byProduct = Object.fromEntries((await res.json()).map((r) => [r.product_id, r]));

    expect(byProduct[1].id).toBe(4);
    expect(byProduct[2].id).toBe(8);
  });

  test('returns an empty array when no rates exist yet', async ({ request }) => {
    ctx.mockPrisma.rateSheet.findMany.mockResolvedValue([]);
    const res = await request.get('/api/rates?date=2020-01-01', { headers: bearer(makeAdminToken()) });
    expect(await res.json()).toEqual([]);
  });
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

  test('retires the previous current rate and creates the new one as current', async ({ request }) => {
    const res = await post(request, { product_id: 1, purchase_price: 40, selling_price: 55, effective_date: '2099-01-01' });

    expect(res.status()).toBe(201);
    expect(txOps.updateMany.calls[0][0]).toEqual({
      where: { product_id: 1, is_current: true },
      data: { is_current: false },
    });
    expect(txOps.create.calls[0][0].data).toMatchObject({
      product_id: 1, purchase_price: 40, selling_price: 55, is_current: true,
    });
    expect(await res.json()).toMatchObject({ id: 77, selling_price: 55 });
  });

  test('writes a RATE_CREATED audit record', async ({ request }) => {
    await post(request, { product_id: 1, purchase_price: 40, selling_price: 55, effective_date: '2099-01-01' });
    const { data } = audit.calls[0][0];
    expect(data).toMatchObject({ action: 'RATE_CREATED', table_name: 'rate_sheet', record_id: 77, user_id: 1 });
    expect(JSON.parse(data.new_values)).toMatchObject({ product_id: 1, selling_price: '55', purchase_price: '40' });
  });

  test('today is allowed for a regular admin', async ({ request }) => {
    const today = new Date();
    const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const res = await post(request, { product_id: 1, purchase_price: 1, selling_price: 2, effective_date: iso });
    expect(res.status()).toBe(201);
  });

  test('a regular admin cannot backdate, and nothing is written', async ({ request }) => {
    const res = await post(request, { product_id: 1, purchase_price: 1, selling_price: 2, effective_date: '2020-01-01' });
    expect(res.status()).toBe(403);
    expect(txOps.create.calls).toHaveLength(0);
    expect(audit.calls).toHaveLength(0);
  });

  test('a super admin can backdate', async ({ request }) => {
    const res = await post(
      request,
      { product_id: 1, purchase_price: 1, selling_price: 2, effective_date: '2020-01-01' },
      makeSuperAdminToken(),
    );
    expect(res.status()).toBe(201);
  });

  test('validation rejects negative/non-numeric prices and bad ids', async ({ request }) => {
    const base = { product_id: 1, purchase_price: 1, selling_price: 2, effective_date: '2099-01-01' };
    const bad = [
      { ...base, purchase_price: -1 },
      { ...base, selling_price: -0.01 },
      { ...base, purchase_price: '40' },
      { ...base, product_id: 0 },
      { ...base, product_id: 1.5 },
      { ...base, effective_date: '' },
      { ...base, effective_date: undefined },
    ];
    for (const body of bad) {
      const res = await post(request, body);
      expect(res.status(), JSON.stringify(body)).toBe(400);
    }
    expect(txOps.create.calls).toHaveLength(0);
  });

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

  test('same effective date: updates in place and audits old/new values', async ({ request }) => {
    const updater = recorder(async ({ data }) => ({
      ...existing,
      ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)),
    }));
    ctx.mockPrisma.rateSheet.update.mockImplementation(updater);

    const res = await put(request, 1, { selling_price: 60 });
    expect(res.status()).toBe(200);
    expect(updater.calls[0][0].where).toEqual({ id: 1 });
    expect(txOps.create.calls).toHaveLength(0);

    const { data } = audit.calls[0][0];
    expect(data.action).toBe('RATE_UPDATED');
    expect(JSON.parse(data.old_values)).toMatchObject({ selling_price: '50.00', is_current: true });
    expect(JSON.parse(data.new_values)).toMatchObject({ selling_price: '60' });
  });

  test('a changed effective date creates a NEW row and retires the old current rate', async ({ request }) => {
    const res = await put(request, 1, { purchase_price: 41, selling_price: 61, effective_date: '2099-02-01' });

    expect(res.status()).toBe(200);
    expect(txOps.updateMany.calls[0][0]).toEqual({ where: { product_id: 1, is_current: true }, data: { is_current: false } });
    expect(txOps.create.calls[0][0].data).toMatchObject({ product_id: 1, purchase_price: 41, selling_price: 61, is_current: true });
    expect(await res.json()).toMatchObject({ id: 88 });

    const { data } = audit.calls[0][0];
    expect(data.record_id).toBe(88);
    expect(JSON.parse(data.old_values)).toMatchObject({ selling_price: '50.00' });
  });

  test('a regular admin cannot move the effective date into the past', async ({ request }) => {
    const res = await put(request, 1, { purchase_price: 1, selling_price: 2, effective_date: '2020-01-01' });
    expect(res.status()).toBe(403);
    expect(txOps.create.calls).toHaveLength(0);
  });

  test('a super admin can move the effective date into the past', async ({ request }) => {
    const res = await put(
      request, 1,
      { purchase_price: 1, selling_price: 2, effective_date: '2020-01-01' },
      makeSuperAdminToken(),
    );
    expect(res.status()).toBe(200);
    expect(txOps.create.calls).toHaveLength(1);
  });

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

  test('rejects invalid ids and bodies with 400', async ({ request }) => {
    expect((await put(request, 'abc', { selling_price: 1 })).status()).toBe(400);
    expect((await put(request, 0, { selling_price: 1 })).status()).toBe(400);
    expect((await put(request, 1, { selling_price: -5 })).status()).toBe(400);
    expect((await put(request, 1, { is_current: 'yes' })).status()).toBe(400);
  });
});

// ─── DELETE ───────────────────────────────────────────────────────────────────

test.describe('DELETE /api/rates/:id', () => {
  test('soft-deactivates (is_current=false) rather than deleting, and audits it', async ({ request }) => {
    const updater = recorder(async () => ({ id: 3, product_id: 9, is_current: false }));
    const audit = recorder();
    ctx.mockPrisma.rateSheet.update.mockImplementation(updater);
    ctx.mockPrisma.auditLog.create.mockImplementation(audit);

    const res = await request.delete('/api/rates/3', { headers: bearer(makeAdminToken()) });

    expect(res.status()).toBe(200);
    expect((await res.json()).message).toMatch(/removed/i);
    expect(updater.calls[0][0]).toEqual({ where: { id: 3 }, data: { is_current: false } });
    const { data } = audit.calls[0][0];
    expect(data).toMatchObject({ action: 'RATE_DEACTIVATED', record_id: 3 });
    expect(JSON.parse(data.new_values)).toMatchObject({ is_current: false, product_id: 9 });
  });

  test('re-throws unexpected errors as 500 and rejects bad ids', async ({ request }) => {
    ctx.mockPrisma.rateSheet.update.mockRejectedValue(new Error('boom'));
    expect((await request.delete('/api/rates/3', { headers: bearer(makeAdminToken()) })).status()).toBe(500);
    expect((await request.delete('/api/rates/xyz', { headers: bearer(makeAdminToken()) })).status()).toBe(400);
  });
});
