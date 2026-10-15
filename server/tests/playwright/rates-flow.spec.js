'use strict';

/**
 * Rates — behavioural tests on an in-memory rate sheet.
 *
 * Covers the rules the status-code-only specs cannot: purchase-price
 * redaction, historical lookup by date, immutable history on date change,
 * backdating permissions and is_current bookkeeping.
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');
const { installFakeDb, standardSeed } = require('../helpers/fake-db');

const { test, ctx, makeAdminToken, makeSuperAdminToken, makeSalespersonToken } = setupSuite();

const adminAuth = () => ({ Authorization: `Bearer ${makeAdminToken()}` });
const superAuth = () => ({ Authorization: `Bearer ${makeSuperAdminToken()}` });
const salesAuth = () => ({ Authorization: `Bearer ${makeSalespersonToken()}` });

const dayOffset = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString('en-CA');
};

let db;

test.beforeEach(() => {
  db = installFakeDb(ctx.mockPrisma, standardSeed({
    rates: [
      { id: 1, product_id: 1, selling_price: 50, purchase_price: 40, effective_date: new Date('2026-01-01'), is_current: false },
      { id: 2, product_id: 1, selling_price: 55, purchase_price: 44, effective_date: new Date('2026-03-01'), is_current: true },
      { id: 3, product_id: 2, selling_price: 30, purchase_price: 20, effective_date: new Date('2026-01-01'), is_current: true },
    ],
  }));

  const m = ctx.mockPrisma;
  const byProduct = (rate) => ({ ...rate, product: db.products.find((p) => p.id === rate.product_id) });

  m.rateSheet.findMany.mockImplementation(async ({ where } = {}) => {
    let rows = db.rates;
    if (where?.is_current !== undefined) rows = rows.filter((r) => r.is_current === where.is_current);
    if (where?.effective_date?.lte) rows = rows.filter((r) => r.effective_date <= where.effective_date.lte);
    return rows.map(byProduct);
  });
  m.rateSheet.findUnique.mockImplementation(async ({ where }) => db.rates.find((r) => r.id === where.id) || null);
  m.rateSheet.update.mockImplementation(async ({ where, data }) => {
    const rate = db.rates.find((r) => r.id === where.id);
    if (!rate) throw Object.assign(new Error('nf'), { code: 'P2025' });
    Object.entries(data).forEach(([k, v]) => { if (v !== undefined) rate[k] = v; });
    return rate;
  });
  m.rateSheet.updateMany.mockImplementation(async ({ where, data }) => {
    const rows = db.rates.filter((r) => r.product_id === where.product_id && (where.is_current === undefined || r.is_current === where.is_current));
    rows.forEach((r) => Object.assign(r, data));
    return { count: rows.length };
  });
  m.rateSheet.create.mockImplementation(async ({ data }) => {
    const row = { id: db.rates.length + 10, ...data };
    db.rates.push(row);
    return row;
  });
});

// ─── GET /api/rates ──────────────────────────────────────────────────────────

test.describe('GET /api/rates', () => {
  test('admin sees current rates with purchase price and profit', async ({ request }) => {
    const res = await request.get('/api/rates', { headers: adminAuth() });
    expect(res.status()).toBe(200);
    const rates = await res.json();
    expect(rates.map((r) => r.id).sort()).toEqual([2, 3]);
    expect(rates.find((r) => r.id === 2)).toMatchObject({ purchase_price: 44, selling_price: 55, profit: 11 });
  });

  test('salesperson never receives purchase price or profit (current rates)', async ({ request }) => {
    const rates = await (await request.get('/api/rates', { headers: salesAuth() })).json();
    expect(rates.length).toBeGreaterThan(0);
    rates.forEach((r) => {
      expect(r).not.toHaveProperty('purchase_price');
      expect(r).not.toHaveProperty('profit');
      expect(r).toHaveProperty('selling_price');
    });
  });

  test('salesperson never receives purchase price on a historical (?date=) lookup', async ({ request }) => {
    const rates = await (await request.get('/api/rates?date=2026-02-01', { headers: salesAuth() })).json();
    expect(rates.length).toBeGreaterThan(0);
    rates.forEach((r) => expect(r).not.toHaveProperty('purchase_price'));
  });

  test('?date= returns the rate in force on that date, one per product', async ({ request }) => {
    const feb = await (await request.get('/api/rates?date=2026-02-01', { headers: adminAuth() })).json();
    expect(feb.find((r) => r.product_id === 1)).toMatchObject({ id: 1, selling_price: 50 });
    expect(feb).toHaveLength(2);

    const apr = await (await request.get('/api/rates?date=2026-04-01', { headers: adminAuth() })).json();
    expect(apr.find((r) => r.product_id === 1)).toMatchObject({ id: 2, selling_price: 55 });

    const before = await (await request.get('/api/rates?date=2025-01-01', { headers: adminAuth() })).json();
    expect(before).toEqual([]);
  });

  test('?date= prefers the is_current rate, then the newest id, when two share a day', async ({ request }) => {
    db.rates.push({ id: 7, product_id: 2, selling_price: 33, purchase_price: 22, effective_date: new Date('2026-01-01'), is_current: false });
    const rates = await (await request.get('/api/rates?date=2026-02-01', { headers: adminAuth() })).json();
    expect(rates.find((r) => r.product_id === 2).id).toBe(3); // is_current wins over higher id

    db.rates.find((r) => r.id === 3).is_current = false;
    const again = await (await request.get('/api/rates?date=2026-02-01', { headers: adminAuth() })).json();
    expect(again.find((r) => r.product_id === 2).id).toBe(7); // equal flags → higher id wins
  });
});

// ─── POST /api/rates ─────────────────────────────────────────────────────────

test.describe('POST /api/rates', () => {
  const body = (extra = {}) => ({ product_id: 2, purchase_price: 22, selling_price: 32, effective_date: dayOffset(0), ...extra });

  test('creates a new current rate and retires the previous one (history preserved)', async ({ request }) => {
    const res = await request.post('/api/rates', { headers: adminAuth(), data: body() });
    expect(res.status()).toBe(201);

    const forProduct = db.rates.filter((r) => r.product_id === 2);
    expect(forProduct).toHaveLength(2);
    expect(forProduct.filter((r) => r.is_current)).toHaveLength(1);
    expect(forProduct.find((r) => r.id === 3).is_current).toBe(false);
    expect(db.auditLogs.map((a) => a.action)).toContain('RATE_CREATED');
  });

  test('does not touch other products', async ({ request }) => {
    await request.post('/api/rates', { headers: adminAuth(), data: body() });
    expect(db.rates.find((r) => r.id === 2).is_current).toBe(true);
  });

  test('returns 404 for an unknown product', async ({ request }) => {
    const res = await request.post('/api/rates', { headers: adminAuth(), data: body({ product_id: 99 }) });
    expect(res.status()).toBe(404);
  });

  test('regular admin cannot backdate; super admin can', async ({ request }) => {
    const past = body({ effective_date: dayOffset(-5) });
    expect((await request.post('/api/rates', { headers: adminAuth(), data: past })).status()).toBe(403);
    expect((await request.post('/api/rates', { headers: superAuth(), data: past })).status()).toBe(201);
  });

  test('regular admin can set a future effective date', async ({ request }) => {
    const res = await request.post('/api/rates', { headers: adminAuth(), data: body({ effective_date: dayOffset(7) }) });
    expect(res.status()).toBe(201);
  });

  test('rejects negative prices, bad dates and missing fields with 400', async ({ request }) => {
    for (const bad of [
      body({ selling_price: -1 }),
      body({ purchase_price: -1 }),
      body({ effective_date: '' }),
      body({ effective_date: 'garbage' }),
      body({ effective_date: '2026-02-31' }),
      { product_id: 2 },
      { ...body(), product_id: 'abc' },
    ]) {
      const res = await request.post('/api/rates', { headers: adminAuth(), data: bad });
      expect(res.status(), JSON.stringify(bad)).toBe(400);
    }
  });
});

// ─── PUT /api/rates/:id ──────────────────────────────────────────────────────

test.describe('PUT /api/rates/:id', () => {
  test('updating prices without changing the date edits the rate in place', async ({ request }) => {
    const res = await request.put('/api/rates/3', { headers: adminAuth(), data: { selling_price: 35, purchase_price: 24 } });
    expect(res.status()).toBe(200);
    expect(db.rates.find((r) => r.id === 3)).toMatchObject({ selling_price: 35, purchase_price: 24, is_current: true });
    expect(db.rates).toHaveLength(3);
    expect(db.auditLogs.map((a) => a.action)).toContain('RATE_UPDATED');
  });

  test('changing the effective date creates a new rate and keeps the old one as history', async ({ request }) => {
    const res = await request.put('/api/rates/3', {
      headers: adminAuth(),
      data: { selling_price: 36, purchase_price: 25, effective_date: dayOffset(3) },
    });
    expect(res.status()).toBe(200);

    const forProduct = db.rates.filter((r) => r.product_id === 2);
    expect(forProduct).toHaveLength(2);
    expect(db.rates.find((r) => r.id === 3)).toMatchObject({ selling_price: 30, is_current: false });
    const created = forProduct.find((r) => r.id !== 3);
    expect(created).toMatchObject({ selling_price: 36, purchase_price: 25, is_current: true });
  });

  test('changing only the effective date inherits the existing prices', async ({ request }) => {
    const res = await request.put('/api/rates/3', { headers: adminAuth(), data: { effective_date: dayOffset(3) } });
    expect(res.status()).toBe(200);
    const created = db.rates.find((r) => r.product_id === 2 && r.id !== 3);
    expect(created).toMatchObject({ selling_price: 30, purchase_price: 20, is_current: true });
  });

  test('regular admin cannot move a rate into the past; super admin can', async ({ request }) => {
    const data = { effective_date: dayOffset(-10) };
    expect((await request.put('/api/rates/3', { headers: adminAuth(), data })).status()).toBe(403);
    expect(db.rates).toHaveLength(3); // nothing changed
    expect((await request.put('/api/rates/3', { headers: superAuth(), data })).status()).toBe(200);
  });

  test('can toggle is_current', async ({ request }) => {
    const res = await request.put('/api/rates/1', { headers: adminAuth(), data: { is_current: true } });
    expect(res.status()).toBe(200);
    expect(db.rates.find((r) => r.id === 1).is_current).toBe(true);
  });

  test('returns 404 for an unknown rate and 400 for a bad id or body', async ({ request }) => {
    expect((await request.put('/api/rates/99', { headers: adminAuth(), data: { selling_price: 1 } })).status()).toBe(404);
    expect((await request.put('/api/rates/abc', { headers: adminAuth(), data: { selling_price: 1 } })).status()).toBe(400);
    expect((await request.put('/api/rates/3', { headers: adminAuth(), data: { selling_price: -1 } })).status()).toBe(400);
    expect((await request.put('/api/rates/3', { headers: adminAuth(), data: { effective_date: 'garbage' } })).status()).toBe(400);
  });
});

// ─── DELETE /api/rates/:id ───────────────────────────────────────────────────

test.describe('DELETE /api/rates/:id', () => {
  test('deactivates the rate (is_current=false) without deleting history', async ({ request }) => {
    const res = await request.delete('/api/rates/3', { headers: adminAuth() });
    expect(res.status()).toBe(200);
    expect((await res.json()).message).toMatch(/removed/i);
    expect(db.rates.find((r) => r.id === 3).is_current).toBe(false);
    expect(db.rates).toHaveLength(3);
    expect(db.auditLogs.map((a) => a.action)).toContain('RATE_DEACTIVATED');
  });

  test('returns 404 for an unknown rate and 400 for a bad id', async ({ request }) => {
    expect((await request.delete('/api/rates/99', { headers: adminAuth() })).status()).toBe(404);
    expect((await request.delete('/api/rates/abc', { headers: adminAuth() })).status()).toBe(400);
  });
});
