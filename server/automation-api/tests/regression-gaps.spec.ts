import { test, expect } from '../src/fixtures';
import { istDate } from '../src/dates';

// Scenarios that used to live only in the mocked suite. Each one runs against the deployed backend and its real database.

const item = (body: any, productId: number) => (body.items as any[]).find((i) => i.id === productId);

// Morning 20 in / 5 left (sold 15); Midday 5 + 10 in / 6 left; Evening 6 + 8 in / 3 left. The admin's day: 35 sold.
async function fullDay(day: any) {
  await day.save(day.morning, { stock_received: 20, night_stock: 5 }, true);
  await day.save(day.midday, { stock_received: 10, night_stock: 6 }, true);
  await day.save(day.evening, { stock_received: 8, night_stock: 3 }, true);
}

test.describe('Report edge cases', () => {
  test('a non-numeric ?userId= is ignored, as if no filter was given', async ({ day, admin }) => {
    await fullDay(day);
    const res = await admin.get(`/api/reports/daily/${day.date}?userId=abc`);
    expect(res.status).toBe(200);
    expect(item(res.body, day.product.id)).toMatchObject({ sold_qty: 35 });
  });

  test('a one-day range gives the same figures as the daily report', async ({ day, admin }) => {
    await day.save(day.morning, { stock_received: 20, night_stock: 5 }, true);
    const daily = item((await admin.get(`/api/reports/daily/${day.date}`)).body, day.product.id);
    const range = await admin.get(`/api/reports/daily/${day.date}/${day.date}`);
    expect(range.body.days).toBe(1);
    expect(item(range.body, day.product.id)).toEqual(daily);
  });

  test('a salesperson range report hides purchase price and profit', async ({ day, sales }) => {
    await day.save(day.morning, { stock_received: 20, night_stock: 5 }, true);
    const res = await sales.get(`/api/reports/daily/${day.date}/${day.date}`);
    expect(res.status).toBe(200);
    expect(item(res.body, day.product.id)).toMatchObject({ sold_qty: 15 });
    expect(JSON.stringify(res.body)).not.toContain('purchase_price');
    expect(res.body.totalProfit).toBeUndefined();
  });

  test('the top product is the one with the highest sales', async ({ day, admin }) => {
    await fullDay(day);
    const res = await admin.get(`/api/reports/daily/${day.date}`);
    // The date is isolated, so this product is the only one sold.
    expect(item(res.body, day.product.id).sold_qty).toBe(35);
    expect(res.body.topProduct).toBe(item(res.body, day.product.id).productName);
  });

  test('the per-salesperson report leaves out a product that salesperson did not sell', async ({ day, admin, run }) => {
    await day.save(day.morning, { stock_received: 5, night_stock: 5 }, true); // opening 0 + 5 in, 5 left: sold 0
    const res = await admin.get(`/api/reports/salespersons/${day.date}/${day.date}`);
    expect(res.status).toBe(200);
    const mine = (res.body.salespersons as any[]).find((s) => s.username === run.salesperson!.username);
    expect(mine?.products ?? []).toEqual([]);
  });

  test('a negative sold quantity (a stock correction) is kept in the per-salesperson report', async ({ day, admin, run }) => {
    await day.save(day.morning, { stock_received: 3, night_stock: 5 }, true); // sold -2 at 15 each
    const res = await admin.get(`/api/reports/salespersons/${day.date}/${day.date}`);
    const mine = (res.body.salespersons as any[]).find((s) => s.username === run.salesperson!.username);
    expect(mine.products[0].sold_qty).toBe(-2);
    expect(mine.totalSales).toBe(-30);
    expect(res.body.grandTotalSales).toBe(-30);
  });
});

test.describe('Rate edge cases', () => {
  test('an admin who is not a super admin can set a rate effective today or later', async ({ admin, make, run }) => {
    test.skip(run.adminIsSuper, 'the configured admin is a super admin, so past dates are allowed');
    const product = await make.product();
    const future = istDate(5);
    const now = await admin.post('/api/rates', { product_id: product.id, purchase_price: 5, selling_price: 8, effective_date: istDate() });
    expect(now.status, JSON.stringify(now.body)).toBe(201);
    const past = await admin.post('/api/rates', { product_id: product.id, purchase_price: 5, selling_price: 8, effective_date: istDate(-1) });
    expect(past.status).toBe(403);
    expect(past.body.message).toBe('Only super administrators can set effective dates in the past');
    const later = await admin.post('/api/rates', { product_id: product.id, purchase_price: 6, selling_price: 9, effective_date: future });
    expect(later.status, JSON.stringify(later.body)).toBe(201);
  });

  test('a scheduled price does not replace today\'s until its day', async ({ admin, make }) => {
    const product = await make.product();
    const today = await admin.post('/api/rates', { product_id: product.id, purchase_price: 5, selling_price: 8, effective_date: istDate() });
    const later = await admin.post('/api/rates', { product_id: product.id, purchase_price: 6, selling_price: 9, effective_date: istDate(5) });
    const mine = async () => ((await admin.get('/api/rates')).body as any[]).filter((r) => r.product_id === product.id)
      .map((r) => [r.id, r.is_scheduled]).sort((a, b) => a[0] - b[0]);
    expect(await mine()).toEqual([[today.body.id, false], [later.body.id, true]]);

    // A new price for today leaves the scheduled one waiting
    const newer = await admin.post('/api/rates', { product_id: product.id, purchase_price: 5, selling_price: 8.5, effective_date: istDate() });
    expect(await mine()).toEqual([[later.body.id, true], [newer.body.id, false]]);
  });

  test('an unknown rate is 404 on update and a malformed id is 400 on update and delete', async ({ admin }) => {
    expect((await admin.put('/api/rates/99999999', { selling_price: 5 })).status).toBe(404);
    expect((await admin.put('/api/rates/abc', { selling_price: 5 })).status).toBe(400);
    expect((await admin.del('/api/rates/abc')).status).toBe(400);
  });
});

test.describe('Catalog edge cases', () => {
  test('a malformed id is 400 on product and category update and delete', async ({ admin }) => {
    expect((await admin.put('/api/products/abc', { name: 'x' })).status).toBe(400);
    expect((await admin.del('/api/products/abc')).status).toBe(400);
    expect((await admin.put('/api/categories/abc', { name: 'x' })).status).toBe(400);
    expect((await admin.del('/api/categories/abc')).status).toBe(400);
  });

  test('a product can be created without a category', async ({ admin, make }) => {
    const created = await admin.post('/api/products', { name: make.name('nocat'), unit: 'Liters' });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const id = created.body.id;
    try {
      expect((await admin.get(`/api/products/${id}`)).body.category_id ?? null).toBeNull();
    } finally {
      await admin.del(`/api/products/${id}`);
    }
  });

  test('a product with no type can be created and edited with type: null', async ({ admin, make }) => {
    const product = await make.product({ type: undefined });
    const res = await admin.put(`/api/products/${product.id}`, { name: make.name('typeless'), type: null, unit: 'Liters' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });
});

test.describe('Impossible and unreadable dates', () => {
  test('a day that does not exist is a 400 on the stock sheet, shift locks and the dated rate sheet', async ({ admin }) => {
    const shifts = (await admin.get('/api/shifts')).body as { id: number }[];
    const calls = [
      () => admin.get('/api/inventory/daily/2026-02-31'),
      () => admin.get('/api/inventory/daily/2026-02-31/aggregate'),
      () => admin.get('/api/inventory/lock/shift-lock/2026-02-31'),
      () => admin.post(`/api/inventory/lock/shift-lock/2026-02-31/${shifts[0].id}`),
      () => admin.del(`/api/inventory/lock/shift-lock/2026-02-31/${shifts[0].id}`),
      () => admin.get('/api/rates?date=2026-02-31'),
      () => admin.get('/api/rates?date=not-a-date'),
    ];
    for (const call of calls) {
      const res = await call();
      expect(res.status, JSON.stringify(res.body)).toBe(400);
    }
  });
});

test.describe('Request handling', () => {
  test('a login body that is not JSON, or has no username, is a 400', async ({ anon }) => {
    const text = await anon.post('/api/auth/login', 'username=a&password=b', { 'Content-Type': 'text/plain' });
    expect(text.status).toBe(400);
    const noUser = await anon.post('/api/auth/login', { password: 'whatever-123' });
    expect(noUser.status).toBe(400);
    const nonString = await anon.post('/api/auth/login', { username: { $ne: '' }, password: ['x'] });
    expect(nonString.status).toBe(400);
  });

  test('malformed JSON is a 400, not a 500', async ({ admin }) => {
    const res = await admin.post('/api/categories', '{"name": "a", ', { 'Content-Type': 'application/json' });
    expect(res.status).toBe(400);
  });

  test('an oversized body is a 413', async ({ admin }) => {
    const res = await admin.post('/api/categories', JSON.stringify({ name: 'x'.repeat(200 * 1024) }), { 'Content-Type': 'application/json' });
    expect(res.status).toBe(413);
  });

  test('app settings must be an object', async ({ admin }) => {
    expect((await admin.put('/api/settings/app', [1, 2])).status).toBe(400);
    expect((await admin.put('/api/settings/app', 'text')).status).toBe(400);
  });

  test('signing out clears the cookie', async ({ sales }) => {
    const res = await sales.post('/api/auth/logout');
    expect(res.status).toBe(200);
    expect(res.headers['set-cookie']).toMatch(/token=;/);
  });

  test('quantities at the edges are accepted: zero, decimals and numeric strings', async ({ day }) => {
    for (const value of [0, '0', 0.5, '2.75', 9999999]) {
      const res = await day.save(day.morning, { stock_received: value });
      expect(res.status, `${value}: ${JSON.stringify(res.body)}`).toBe(200);
    }
  });
});
