import { test, expect, openDay } from '../src/fixtures';
import { istDate } from '../src/dates';

const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const item = (body: any, productId: number) => (body.items as any[]).find((i) => i.id === productId);

// One full day, worked out by hand (rate 15 selling / 10 purchase):
//   Morning: 20 in, 5 left                       → flow 20, sold 15
//   Midday:  5 open + 10 + 4 (3 PM) + 2 returned → flow 21, 6 left, sold 15
//   Evening: 6 open + 8, 3 left                  → flow 14, sold 11
// The admin's day: 20 + 10 + (4 + 8) + 2 = 44 in play, only the LAST shift's 3 left, so 41 sold: 615 sales, 205 profit.
async function fullDay(day: any) {
  await day.save(day.morning, { stock_received: 20, night_stock: 5 }, true);
  await day.save(day.midday, { stock_received: 10, stock_3pm_received: 4, route_return: 2, night_stock: 6 }, true);
  await day.save(day.evening, { stock_received: 8, night_stock: 3 }, true);
}

/** A further product on the day, with its own type (the per-salesperson report names products by type) and the day's rate. */
async function extraProduct(make: any, superAdmin: any, day: any, category: any) {
  const product = await make.product({ category_id: typeof category === 'number' ? category : category.id, type: make.name('type') });
  const rate = await superAdmin.post('/api/rates', {
    product_id: product.id, purchase_price: 10, selling_price: 15, effective_date: addDays(day.date, -5),
  });
  expect(rate.status, JSON.stringify(rate.body)).toBe(201);
  return product;
}

/** The Morning salesperson sells 2 of each product (stock not finalised, so the day stays open). */
async function saveMore(day: any, products: any[]) {
  const res = await day.morning.post('/api/inventory/daily', {
    date: day.date, items: products.map((p) => ({ product_id: p.id, stock_received: 3, night_stock: 1 })),
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}

test.describe('Reports on a worked-out day', () => {
  test('the admin day report counts only the last shift\'s closing stock', async ({ day, admin }) => {
    await fullDay(day);
    const res = await admin.get(`/api/reports/daily/${day.date}`);
    expect(res.status).toBe(200);
    expect(res.body.date).toBe(day.date);
    const row = item(res.body, day.product.id);
    expect(row).toMatchObject({
      stock_5am: 20, stock_12pm: 10, stock_3pm: 12, route_return: 2, night_stock: 3,
      total_flow: 44, sold_qty: 41, price: 15, total_sales: 615, purchase_price: 10, total_profit: 205,
      opening_stock: null, unit: day.product.unit,
    });
    // The report's grand totals include this product (other rows may exist on a shared database).
    expect(res.body.totalAmount).toBeGreaterThanOrEqual(615);
    expect(res.body.totalProfit).toBeGreaterThanOrEqual(205);
  });

  test('a salesperson sees only their own shift\'s numbers, with no purchase price or profit', async ({ day, sales }) => {
    await fullDay(day);
    const res = await sales.get(`/api/reports/daily/${day.date}`);
    expect(res.status).toBe(200);
    const row = item(res.body, day.product.id);
    expect(row).toMatchObject({ stock_5am: 20, stock_12pm: 0, stock_3pm: 0, night_stock: 5, total_flow: 20, sold_qty: 15, price: 15, total_sales: 225 });
    expect(row).not.toHaveProperty('purchase_price');
    expect(row).not.toHaveProperty('total_profit');
    expect(res.body.totalProfit).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain('purchase_price');
  });

  test('a later shift\'s own report starts from what was handed over, not the day opening', async ({ day }) => {
    await fullDay(day);
    const res = await day.midday.get(`/api/reports/daily/${day.date}`);
    expect(res.status).toBe(200);
    expect(item(res.body, day.product.id)).toMatchObject({ opening_stock: 5, night_stock: 6, total_flow: 21, sold_qty: 15, total_sales: 225 });
  });

  test('an admin can narrow the report to one salesperson with ?userId=', async ({ day, admin, run }) => {
    await fullDay(day);
    const res = await admin.get(`/api/reports/daily/${day.date}?userId=${run.salesperson!.id}`);
    const row = item(res.body, day.product.id);
    expect(row).toMatchObject({ stock_5am: 20, night_stock: 5, sold_qty: 15, total_sales: 225, total_profit: 75 });
    const none = await admin.get(`/api/reports/daily/${day.date}?userId=99999999`);
    expect(item(none.body, day.product.id)).toBeUndefined();
  });

  test('a salesperson cannot use ?userId= to read someone else', async ({ day, sales }) => {
    await fullDay(day);
    const res = await sales.get(`/api/reports/daily/${day.date}?userId=99999999`);
    expect(item(res.body, day.product.id)).toMatchObject({ sold_qty: 15 });
  });

  test('a range ending on the day counts the day; night stock is taken from the LAST day of the range only', async ({ day, admin }) => {
    await fullDay(day);
    const ending = await admin.get(`/api/reports/daily/${addDays(day.date, -1)}/${day.date}`);
    expect(ending.status).toBe(200);
    expect(ending.body).toMatchObject({ fromDate: addDays(day.date, -1), toDate: day.date, days: 2 });
    expect(item(ending.body, day.product.id)).toMatchObject({ night_stock: 3, sold_qty: 41 });

    // The same day as the FIRST day of a range: its closing stock is not the range's end, so it is not subtracted.
    const starting = await admin.get(`/api/reports/daily/${day.date}/${day.nextDate}`);
    expect(starting.body.days).toBe(2);
    expect(item(starting.body, day.product.id)).toMatchObject({ night_stock: 0, total_flow: 44, sold_qty: 44 });
  });

  test('the report uses the rate in force on the END date of the range', async ({ day, admin, superAdmin }) => {
    await fullDay(day);
    // A later rate, effective the day after: a report that ends on `date` must not see it.
    const later = await superAdmin.post('/api/rates', { product_id: day.product.id, purchase_price: 20, selling_price: 30, effective_date: day.nextDate });
    expect(later.status).toBe(201);
    const onDay = await admin.get(`/api/reports/daily/${day.date}`);
    expect(item(onDay.body, day.product.id)).toMatchObject({ price: 15, total_sales: 615 });
    const range = await admin.get(`/api/reports/daily/${day.date}/${day.nextDate}`);
    expect(item(range.body, day.product.id).price).toBe(30);
  });

  test('a deactivated product drops out of the report', async ({ day, admin }) => {
    await fullDay(day);
    await admin.del(`/api/products/${day.product.id}`);
    const res = await admin.get(`/api/reports/daily/${day.date}`);
    expect(item(res.body, day.product.id)).toBeUndefined();
  });

  test('items are ordered by category, then by product position', async ({ day, admin, make, superAdmin }) => {
    // Created so that id order differs from report order: a product in a LATER category first, then a second product in
    // the day product's own category. The report must still put both of the day's category first.
    const later = await extraProduct(make, superAdmin, day, await make.category());
    const sameCat = await extraProduct(make, superAdmin, day, day.product.category_id);
    await day.save(day.morning, { stock_received: 5, night_stock: 1 });
    await saveMore(day, [later, sameCat]);
    const res = await admin.get(`/api/reports/daily/${day.date}`);
    const ids = (res.body.items as any[]).map((i) => i.id).filter((id) => [day.product.id, later.id, sameCat.id].includes(id));
    expect(ids).toEqual([day.product.id, sameCat.id, later.id]);
  });

  test('an admin can narrow a date range to one salesperson with ?userId=', async ({ day, admin, run }) => {
    await fullDay(day);
    const range = `/api/reports/daily/${addDays(day.date, -1)}/${day.date}`;
    const mine = await admin.get(`${range}?userId=${run.salesperson!.id}`);
    expect(mine.status).toBe(200);
    expect(item(mine.body, day.product.id)).toMatchObject({ stock_5am: 20, stock_12pm: 0, night_stock: 5, sold_qty: 15, total_sales: 225, total_profit: 75 });
    const none = await admin.get(`${range}?userId=99999999`);
    expect(item(none.body, day.product.id)).toBeUndefined();
  });

  test('a day with no entries is an empty report, not an error', async ({ admin }) => {
    const res = await admin.get(`/api/reports/daily/${istDate(-50000)}`);
    expect(res.status).toBe(200);
    expect(res.body.items).toEqual([]);
    expect(res.body.totalAmount).toBe(0);
    expect(res.body.topProduct).toBeNull();
  });
});

test.describe('Per-salesperson report on the same day', () => {
  test('each salesperson\'s sold quantity, sales and profit add up to the day', async ({ day, admin, run }) => {
    await fullDay(day);
    const res = await admin.get(`/api/reports/salespersons/${day.date}/${day.date}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ fromDate: day.date, toDate: day.date, days: 1 });
    const mine = (res.body.salespersons as any[]).filter((s) => s.products.some((p: any) => p.productName === (day.product.type || day.product.name)));
    expect(mine).toHaveLength(3);
    const by = Object.fromEntries(mine.map((s) => [s.shift, s]));
    expect(by.Morning.username).toBe(run.salesperson!.username);
    expect([by.Morning, by.Midday, by.Evening].map((s) => [s.products[0].sold_qty, s.totalSales, s.totalProfit])).toEqual([
      [15, 225, 75],
      [15, 225, 75],
      [11, 165, 55],
    ]);
    expect(mine.reduce((s, u) => s + u.totalSales, 0)).toBe(615);
    expect(mine.reduce((s, u) => s + u.totalProfit, 0)).toBe(205);
    expect(res.body.grandTotalSales).toBeGreaterThanOrEqual(615);
    expect(res.body.grandTotalProfit).toBeGreaterThanOrEqual(205);
  });

  test('the list is sorted by username', async ({ day, admin }) => {
    await fullDay(day);
    const names = ((await admin.get(`/api/reports/salespersons/${day.date}/${day.date}`)).body.salespersons as any[]).map((s) => s.username);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });

  test('each salesperson\'s products are ordered by category, then by product position', async ({ day, admin, make, superAdmin, run }) => {
    const later = await extraProduct(make, superAdmin, day, await make.category());
    const sameCat = await extraProduct(make, superAdmin, day, day.product.category_id);
    const first = await extraProduct(make, superAdmin, day, day.product.category_id);
    // `first` is created last but moved to the top of its category; the day product is left out (no stock).
    const reorder = await admin.patch('/api/products/reorder', { productOrders: [
      { id: first.id, display_order: 0 }, { id: day.product.id, display_order: 1 }, { id: sameCat.id, display_order: 2 },
    ] });
    expect(reorder.status, JSON.stringify(reorder.body)).toBe(200);
    await saveMore(day, [later, sameCat, first]);
    const res = await admin.get(`/api/reports/salespersons/${day.date}/${day.date}`);
    const me = (res.body.salespersons as any[]).find((s) => s.userId === run.salesperson!.id);
    const names = (me.products as any[]).map((p) => p.productName).filter((n) => [later.type, sameCat.type, first.type].includes(n));
    expect(names).toEqual([first.type, sameCat.type, later.type]);
  });

  test('a salesperson cannot read it', async ({ sales }) => {
    expect((await sales.get(`/api/reports/salespersons/${istDate()}/${istDate()}`)).status).toBe(403);
  });
});

test.describe('Report date rules', () => {
  test('daily: format, impossible dates and a missing token', async ({ admin, anon }) => {
    const bad = await admin.get('/api/reports/daily/18-12-2026');
    expect(bad.status).toBe(400);
    expect(bad.body.message).toBe('date must be in YYYY-MM-DD format');
    const impossible = await admin.get('/api/reports/daily/2026-02-30');
    expect(impossible.status).toBe(400);
    expect(impossible.body.message).toBe('date is not a valid date');
    expect((await anon.get(`/api/reports/daily/${istDate()}`)).status).toBe(403);
  });

  test('range: reversed, over a year, malformed and impossible', async ({ admin }) => {
    const reversed = await admin.get(`/api/reports/daily/${istDate()}/${istDate(-2)}`);
    expect(reversed.status).toBe(400);
    expect(reversed.body.message).toBe('fromDate must be before or equal to toDate');
    const long = await admin.get('/api/reports/daily/2024-01-01/2025-06-01');
    expect(long.status).toBe(400);
    expect(long.body.message).toBe('Date range cannot exceed 366 days');
    expect((await admin.get('/api/reports/daily/2024-01-01/2024-12-31')).status).toBe(200);
    expect((await admin.get('/api/reports/daily/abc/2024-12-31')).body.message).toBe('fromDate must be in YYYY-MM-DD format');
    expect((await admin.get('/api/reports/daily/2024-02-31/2024-03-31')).body.message).toBe('fromDate is not a valid date');
  });

  test('per-salesperson report uses the same range rules', async ({ admin }) => {
    expect((await admin.get(`/api/reports/salespersons/${istDate()}/${istDate(-2)}`)).status).toBe(400);
    expect((await admin.get('/api/reports/salespersons/2024-01-01/2025-06-01')).status).toBe(400);
    expect((await admin.get('/api/reports/salespersons/xx/yy')).status).toBe(400);
  });
});

test.describe('Products with missing details', () => {
  /** A product with no type and no category, priced 8 / 5 from before `date`. Deactivated afterwards. */
  async function bareProduct(admin: any, superAdmin: any, make: any, onCleanup: any, date: string) {
    const created = await admin.post('/api/products', { name: make.name('bare'), unit: 'Packets' });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    onCleanup(() => admin.del(`/api/products/${created.body.id}`));
    const rate = await superAdmin.post('/api/rates', { product_id: created.body.id, purchase_price: 5, selling_price: 8, effective_date: addDays(date, -5) });
    expect(rate.status, JSON.stringify(rate.body)).toBe(201);
    return created.body;
  }

  test('a product with no type and no category is named by its name, grouped last, and priced in every report', async ({ admin, superAdmin, sales, make, onCleanup, run }) => {
    const date = addDays(istDate(), -(3650 + Math.floor(Math.random() * 30000)));
    const product = await bareProduct(admin, superAdmin, make, onCleanup, date);
    // A past day is closed to salespersons until an admin unlocks it.
    await openDay(admin, date);
    // 6 in, 2 left: 4 sold at 8 = 32 sales, 4 x (8 - 5) = 12 profit.
    const save = await sales.post('/api/inventory/daily', { date, items: [{ product_id: product.id, stock_received: 6, night_stock: 2 }] });
    expect(save.status, JSON.stringify(save.body)).toBe(200);
    const money = { sold_qty: 4, price: 8, total_sales: 32, purchase_price: 5, total_profit: 12 };

    const daily = (await admin.get(`/api/reports/daily/${date}?userId=${run.salesperson!.id}`)).body;
    const row = item(daily, product.id);
    expect(row).toMatchObject({ productName: product.name, productType: '', category: 'Uncategorized', category_display_order: 999, unit: 'Packets', ...money });
    // Uncategorised products come after every categorised one.
    const items = daily.items as any[];
    expect(items.slice(items.indexOf(row)).every((i) => i.category_display_order === 999)).toBe(true);

    const range = item((await admin.get(`/api/reports/daily/${date}/${addDays(date, 1)}?userId=${run.salesperson!.id}`)).body, product.id);
    expect(range).toMatchObject({ productType: '', category: 'Uncategorized', stock_5am: 6, total_flow: 6, price: 8, purchase_price: 5 });

    const per = (await admin.get(`/api/reports/salespersons/${date}/${date}`)).body.salespersons as any[];
    const mine = per.find((s) => s.userId === run.salesperson!.id);
    const perRow = (mine.products as any[]).find((p) => p.productName === product.name);
    expect(perRow).toMatchObject({ unit: 'Packets', category: 'Uncategorized', sold_qty: 4, price: 8, total_sales: 32, total_profit: 12 });

    const agg = ((await admin.get(`/api/inventory/range/aggregate?startDate=${date}&endDate=${date}`)).body.products as any[]).find((p) => p.product_id === product.id);
    expect(agg).toMatchObject({
      product_name: product.name, product_full_name: product.name, category: 'Other', category_order: 999,
      total_intake: 6, total_route_return: 0, total_sold: 4, selling_price: 8, purchase_price: 5, total_sales: 32, total_profit: 12,
    });
  });

  test('a product with no rate on the day keeps its sold quantity in the per-salesperson report, priced at zero', async ({ admin, sales, make, run }) => {
    const product = await make.product(); // its default rate starts today, so a far-past day has none
    const date = addDays(istDate(), -(3650 + Math.floor(Math.random() * 30000)));
    // A past day is closed to salespersons until an admin unlocks it.
    await openDay(admin, date);
    expect((await sales.post('/api/inventory/daily', { date, items: [{ product_id: product.id, stock_received: 5, night_stock: 1 }] })).status).toBe(200);
    const per = (await admin.get(`/api/reports/salespersons/${date}/${date}`)).body.salespersons as any[];
    const mine = per.find((s) => s.userId === run.salesperson!.id);
    const row = (mine.products as any[]).find((p) => p.productName === product.type);
    expect(row).toMatchObject({ sold_qty: 4, price: 0, total_sales: 0, total_profit: 0 });
    expect(Number.isFinite(mine.totalSales)).toBe(true);
  });
});

