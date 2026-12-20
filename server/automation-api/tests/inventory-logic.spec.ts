import { test, expect } from '../src/fixtures';
import { Api } from '../src/api';

async function fullDay(day: any) {
  await day.save(day.morning, { stock_received: 20, night_stock: 5 }, true);
  await day.save(day.midday, { stock_received: 10, stock_3pm_received: 4, route_return: 2, night_stock: 6 }, true);
  await day.save(day.evening, { stock_received: 8, night_stock: 3 }, true);
}

test.describe('Two salespersons on one shift', () => {
  test('their stock adds up on the admin day view, and the next shift opens with the sum', async ({ day, make, admin }) => {
    const second = await make.salesperson();
    const login = await Api.login(second.username, second.password);
    expect(login.status).toBe(200);
    const other = await Api.create(login.body.accessToken);
    try {
      await day.save(day.morning, { stock_received: 10, night_stock: 2 });
      await day.save(other, { stock_received: 6, night_stock: 1 });
      const mid = await day.aggregate();
      expect(mid.shifts[0]).toMatchObject({ intake: 16, night_stock: 3, opening: 0, sold_qty: 13 });
      // Not finalised yet: the next shift's opening is unknown.
      expect(mid.shifts[1].opening).toBeNull();
      expect(mid.total_sold).toBeNull();

      // One finalising locks the shift for both of them.
      await day.save(day.morning, { stock_received: 10, night_stock: 2 }, true);
      expect((await day.save(other, { stock_received: 7 })).status).toBe(403);
      expect((await day.read(day.midday)).opening_stock).toBe(3);
      const done = await day.aggregate();
      expect(done.shifts[1].opening).toBe(3);
      expect(done.shifts[0].is_finalized).toBe(true);

      // Filtering the day view by one person shows only theirs, while the chain still uses everyone's closing stock.
      const users = (await admin.get('/api/users')).body as any[];
      const id = users.find((u) => u.username === second.username).id;
      const filtered = (await admin.get(`/api/inventory/daily/${day.date}/aggregate?userId=${id}`)).body.products.find((p: any) => p.product_id === day.product.id);
      expect(filtered.shifts[0]).toMatchObject({ intake: 6, night_stock: 1 });
      expect(filtered.shifts[1].opening).toBe(3);
    } finally {
      await other.dispose();
    }
  });
});

test.describe('Day view before and after finalising', () => {
  test('until the earlier shift is finalised the later shifts and the day total stay unknown', async ({ day }) => {
    await day.save(day.morning, { stock_received: 5, night_stock: 1 });
    const row = await day.aggregate();
    expect(row.shifts.map((s: any) => s.opening)).toEqual([0, null, null]);
    expect(row.shifts.map((s: any) => s.sold_qty)).toEqual([4, null, null]);
    expect(row.total_sold).toBeNull();
    expect(row.shifts.map((s: any) => s.is_finalized)).toEqual([false, false, false]);

    await day.save(day.morning, { stock_received: 5, night_stock: 1 }, true);
    const after = await day.aggregate();
    expect(after.shifts[1].opening).toBe(1);
    expect(after.shifts[1].sold_qty).toBe(1);
  });

  test('a shift sees only its own rows', async ({ day }) => {
    await day.save(day.morning, { stock_received: 9, night_stock: 4 });
    const midday = await day.read(day.midday);
    expect(midday.stock_received).toBe('');
    expect(midday.night_stock).toBe('');
  });

  test('a product id sent as a numeric string is accepted; a non-numeric one is not', async ({ day }) => {
    const ok = await day.morning.post('/api/inventory/daily', { date: day.date, items: [{ product_id: String(day.product.id), stock_received: 2 }] });
    expect(ok.status).toBe(200);
    const bad = await day.morning.post('/api/inventory/daily', { date: day.date, items: [{ product_id: 'abc', stock_received: 2 }] });
    expect(bad.status).toBe(400);
  });

  test('an invalid date is a 400 on every inventory read', async ({ admin, sales }) => {
    expect((await sales.get('/api/inventory/daily/not-a-date')).status).toBe(400);
    expect((await admin.get('/api/inventory/daily/not-a-date/aggregate')).status).toBe(400);
    expect((await admin.get('/api/inventory/daily/not-a-date/shifts-summary')).status).toBe(400);
  });

  test('the shifts summary shows each shift\'s numbers for the product', async ({ day, admin }) => {
    await fullDay(day);
    const res = await admin.get(`/api/inventory/daily/${day.date}/shifts-summary`);
    expect(res.status).toBe(200);
    const find = (shift: string) => (res.body[shift].items as any[]).find((i) => i.product_id === day.product.id);
    // Worked out by hand at 15 a unit: each shift opens with the previous shift's closing stock.
    expect(find('Morning')).toMatchObject({ opening_stock: null, stock_received: 20, night_stock: 5, total_stock: 20, sold_qty: 15, total_sales: 225, selling_price: 15 });
    expect(find('Midday')).toMatchObject({ opening_stock: 5, stock_received: 10, stock_3pm: 4, route_return: 2, night_stock: 6, total_stock: 21, sold_qty: 15, total_sales: 225 });
    expect(find('Evening')).toMatchObject({ opening_stock: 6, stock_received: 8, night_stock: 3, total_stock: 14, sold_qty: 11, total_sales: 165 });
    // Only the Midday shift carries the 3 PM and route-return columns.
    expect(find('Morning')).not.toHaveProperty('route_return');
    expect(find('Evening')).not.toHaveProperty('stock_3pm');
    for (const shift of ['Morning', 'Midday', 'Evening']) expect(res.body[shift].is_locked).toBe(true);
  });
});

test.describe('Range aggregate over several days', () => {
  test('intake, returns, sold quantity and money add up across days', async ({ day, admin }) => {
    await fullDay(day);
    // Day 2: the evening closing of day 1 (3) is the Morning opening, so 3 + 4 in, 1 left = 6 sold.
    await day.morning.post('/api/inventory/daily', { date: day.nextDate, items: [{ product_id: day.product.id, stock_received: 4, night_stock: 1 }] });
    const range = await admin.get(`/api/inventory/range/aggregate?startDate=${day.date}&endDate=${day.nextDate}`);
    expect(range.status).toBe(200);
    const row = (range.body.products as any[]).find((p) => p.product_id === day.product.id);
    // Day 1: 20 + (10 + 4) + 8 = 42 in, 2 returned, 15 + 15 + 11 = 41 sold. Day 2: 4 in, 6 sold.
    expect(row).toMatchObject({ total_intake: 46, total_route_return: 2, total_sold: 47, selling_price: 15, purchase_price: 10, total_sales: 705, total_profit: 235 });

    const first = (await admin.get(`/api/inventory/range/aggregate?startDate=${day.date}&endDate=${day.date}`)).body.products.find((p: any) => p.product_id === day.product.id);
    expect(first).toMatchObject({ total_intake: 42, total_sold: 41 });
  });

  test('filtering by salesperson narrows it to their rows', async ({ day, admin, run }) => {
    await fullDay(day);
    const mine = (await admin.get(`/api/inventory/range/aggregate?startDate=${day.date}&endDate=${day.date}&userId=${run.salesperson!.id}`)).body.products.find((p: any) => p.product_id === day.product.id);
    expect(mine).toMatchObject({ total_intake: 20, total_sold: 15, total_sales: 225 });
  });

  test('a range outside the data is zero, not an error', async ({ day, admin }) => {
    const row = (await admin.get(`/api/inventory/range/aggregate?startDate=${day.nextDate}&endDate=${day.nextDate}`)).body.products.find((p: any) => p.product_id === day.product.id);
    expect(row).toMatchObject({ total_intake: 0, total_sold: 0, total_sales: 0 });
  });

  test('missing, reversed or malformed dates are refused; a salesperson is refused', async ({ admin, sales, day }) => {
    expect((await admin.get('/api/inventory/range/aggregate')).body.message).toBe('startDate and endDate are required');
    expect((await admin.get(`/api/inventory/range/aggregate?startDate=${day.nextDate}&endDate=${day.date}`)).body.message).toBe('startDate must be before or equal to endDate');
    expect((await admin.get('/api/inventory/range/aggregate?startDate=abc&endDate=2026-01-01')).status).toBe(400);
    expect((await sales.get(`/api/inventory/range/aggregate?startDate=${day.date}&endDate=${day.date}`)).status).toBe(403);
  });
});
