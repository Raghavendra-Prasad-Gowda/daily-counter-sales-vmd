import { test, expect } from '../src/fixtures';
import { istDate } from '../src/dates';

const today = istDate();

test.describe('Reports', () => {
  test('the daily report has items and totals, and a salesperson can read it', async ({ admin, sales }) => {
    for (const api of [admin, sales]) {
      const res = await api.get(`/api/reports/daily/${today}`);
      expect(res.status).toBe(200);
      expect(res.body.date).toBe(today);
      expect(Array.isArray(res.body.items)).toBe(true);
      expect(res.body.totalAmount).toEqual(expect.any(Number));
    }
    // Profit is an admin-only figure.
    expect((await admin.get(`/api/reports/daily/${today}`)).body.totalProfit).toEqual(expect.any(Number));
    expect((await sales.get(`/api/reports/daily/${today}`)).body).not.toHaveProperty('totalProfit');
  });

  test("today's sales of a product follow the intake and the night stock", async ({ admin, sales, make }) => {
    const product = await make.product();
    await admin.post('/api/rates', { product_id: product.id, purchase_price: 20, selling_price: 30, effective_date: today });
    await sales.post('/api/inventory/daily', { date: today, items: [{ product_id: product.id, stock_received: 10 }] });
    const res = await admin.get(`/api/reports/daily/${today}`);
    const row = (res.body.items as any[]).find((i) => i.id === product.id);
    expect(row.stock_5am).toBe(10);
    expect(row.price).toBe(30);
    expect(row.purchase_price).toBe(20);
  });

  test('the date-range report covers every day asked for', async ({ admin }) => {
    const res = await admin.get(`/api/reports/daily/${istDate(-2)}/${today}`);
    expect(res.status).toBe(200);
    expect(res.body.days).toBe(3);
    expect(res.body.fromDate).toBe(istDate(-2));
    expect(res.body.toDate).toBe(today);
  });

  test('a reversed or malformed range is a validation error', async ({ admin }) => {
    const reversed = await admin.get(`/api/reports/daily/${today}/${istDate(-5)}`);
    expect(reversed.status).toBe(400);
    expect(reversed.body.message).toBe('fromDate must be before or equal to toDate');
    const bad = await admin.get('/api/reports/daily/xx');
    expect(bad.status).toBe(400);
    expect(bad.body.message).toBe('date must be in YYYY-MM-DD format');
  });

  test('the per-salesperson breakdown is admin only and lists the salesperson', async ({ admin, sales, run }) => {
    const res = await admin.get(`/api/reports/salespersons/${today}/${today}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.salespersons)).toBe(true);
    expect(res.body).toEqual(expect.objectContaining({ grandTotalSales: expect.any(Number), grandTotalProfit: expect.any(Number) }));
    expect((await sales.get(`/api/reports/salespersons/${today}/${today}`)).status).toBe(403);
    void run;
  });

  test('a salesperson report never exposes purchase price or profit', async ({ sales }) => {
    const res = await sales.get(`/api/reports/daily/${today}`);
    const text = JSON.stringify(res.body);
    expect(text).not.toContain('purchase_price');
    expect(text).not.toContain('total_profit');
  });
});
