import { test, expect } from '../src/fixtures';
import { istDate } from '../src/dates';

const today = istDate();

const rowFor = (rows: any[], productId: number) => rows.find((r) => r.product_id === productId);

test.describe('Daily stock entry (salesperson, first shift)', () => {
  test('a salesperson saves a quantity and reads it back', async ({ sales, make }) => {
    const product = await make.product();
    const save = await sales.post('/api/inventory/daily', { date: today, items: [{ product_id: product.id, stock_received: 10 }] });
    expect(save.status).toBe(200);
    expect(save.body).toEqual({ saved: 1, finalized: false });

    const read = await sales.get(`/api/inventory/daily/${today}`);
    expect(read.status).toBe(200);
    const row = rowFor(read.body, product.id);
    expect(row).toBeTruthy();
    expect(row.stock_received).toBe(10);
    expect(row.total_stock).toBe(10);
    expect(row.shift_field).toBe('stock_5am');
    expect(row.is_last_shift).toBe(false);
  });

  test('saving again updates the same row instead of adding another', async ({ sales, make }) => {
    const product = await make.product();
    await sales.post('/api/inventory/daily', { date: today, items: [{ product_id: product.id, stock_received: 5 }] });
    await sales.post('/api/inventory/daily', { date: today, items: [{ product_id: product.id, stock_received: 12 }] });
    const rows = (await sales.get(`/api/inventory/daily/${today}`)).body as any[];
    const mine = rows.filter((r) => r.product_id === product.id);
    expect(mine).toHaveLength(1);
    expect(mine[0].stock_received).toBe(12);
  });

  test('decimal quantities are kept', async ({ sales, make }) => {
    const product = await make.product();
    await sales.post('/api/inventory/daily', { date: today, items: [{ product_id: product.id, stock_received: 2.5 }] });
    const row = rowFor((await sales.get(`/api/inventory/daily/${today}`)).body, product.id);
    expect(row.stock_received).toBe(2.5);
  });

  test('negative quantities are saved and the totals carry the sign', async ({ admin, sales, make }) => {
    const product = await make.product();
    await admin.post('/api/rates', { product_id: product.id, purchase_price: 5, selling_price: 10, effective_date: today });
    const save = await sales.post('/api/inventory/daily', { date: today, items: [{ product_id: product.id, stock_received: -3, night_stock: '-2' }] });
    expect(save.status).toBe(200);

    const row = rowFor((await sales.get(`/api/inventory/daily/${today}`)).body, product.id);
    expect(row.stock_received).toBe(-3);
    expect(row.night_stock).toBe(-2);
    expect(row.total_stock).toBe(-3);   // 0 opening + (-3) received
    expect(row.remaining).toBe(-1);     // -3 flow - (-2) closing
    expect(row.total_cost).toBe(-10);   // -1 sold x 10
  });

  test('a negative closing quantity adds to what was sold', async ({ admin, sales, make }) => {
    const product = await make.product();
    await admin.post('/api/rates', { product_id: product.id, purchase_price: 5, selling_price: 10, effective_date: today });
    await sales.post('/api/inventory/daily', { date: today, items: [{ product_id: product.id, stock_received: 10, night_stock: -4 }] });

    const row = rowFor((await sales.get(`/api/inventory/daily/${today}`)).body, product.id);
    expect(row.night_stock).toBe(-4);
    expect(row.remaining).toBe(14);     // 10 - (-4)
    expect(row.total_cost).toBe(140);
  });

  test('a negative value can be corrected to a positive one on the same row', async ({ sales, make }) => {
    const product = await make.product();
    await sales.post('/api/inventory/daily', { date: today, items: [{ product_id: product.id, stock_received: -5 }] });
    await sales.post('/api/inventory/daily', { date: today, items: [{ product_id: product.id, stock_received: 5 }] });
    const mine = ((await sales.get(`/api/inventory/daily/${today}`)).body as any[]).filter((r) => r.product_id === product.id);
    expect(mine).toHaveLength(1);
    expect(mine[0].stock_received).toBe(5);
  });

  test('the price on the row comes from the server rate, not from the client', async ({ admin, sales, make }) => {
    const product = await make.product();
    await admin.post('/api/rates', { product_id: product.id, purchase_price: 30, selling_price: 44, effective_date: today });
    await sales.post('/api/inventory/daily', { date: today, items: [{ product_id: product.id, stock_received: 3, selling_price: 1 }] });
    const row = rowFor((await sales.get(`/api/inventory/daily/${today}`)).body, product.id);
    expect(row.selling_price).toBe(44);
    expect(row.total_cost).toBe(132);
  });

  test('a future date is refused for a salesperson', async ({ sales, make }) => {
    const product = await make.product();
    const res = await sales.post('/api/inventory/daily', { date: istDate(3), items: [{ product_id: product.id, stock_received: 1 }] });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('You cannot enter inventory for a future date.');
  });

  test('a malformed date, an empty item list and an unknown product are refused', async ({ sales, make }) => {
    const product = await make.product();
    const badDate = await sales.post('/api/inventory/daily', { date: '18-12-2026', items: [{ product_id: product.id, stock_received: 1 }] });
    expect(badDate.status).toBe(400);
    expect(badDate.body.message).toBe('Date must be in YYYY-MM-DD format');

    const none = await sales.post('/api/inventory/daily', { date: today, items: [] });
    expect(none.status).toBe(400);

    const unknown = await sales.post('/api/inventory/daily', { date: today, items: [{ product_id: 99999999, stock_received: 1 }] });
    expect(unknown.status).toBe(400);
    expect(unknown.body.message).toBe('Unknown product: 99999999');
  });

  test('non-numeric and oversized quantities are refused; negative ones are accepted', async ({ sales, make }) => {
    const product = await make.product();
    for (const field of ['stock_received', 'stock_3pm_received', 'route_return', 'night_stock']) {
      for (const ok of [-3, '-3']) {
        const res = await sales.post('/api/inventory/daily', { date: today, items: [{ product_id: product.id, [field]: ok }] });
        expect(res.status, `${field}=${ok}`).toBe(200);
      }
      for (const bad of ['abc', 10000000, -10000000, '--3']) {
        const res = await sales.post('/api/inventory/daily', { date: today, items: [{ product_id: product.id, [field]: bad }] });
        expect(res.status, `${field}=${bad}`).toBe(400);
      }
    }
  });

  test('blank quantities count as zero', async ({ sales, make }) => {
    const product = await make.product();
    const res = await sales.post('/api/inventory/daily', { date: today, items: [{ product_id: product.id, stock_received: '' }] });
    expect(res.status).toBe(200);
  });

  test('an unknown product is a 400 that names it, not a "Cannot delete" error', async ({ sales }) => {
    const res = await sales.post('/api/inventory/daily', { date: today, items: [{ product_id: 99999999, stock_received: 1 }] });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Unknown product: 99999999');
  });
});

test.describe('Daily stock as the admin sees it', () => {
  test('the aggregate shows the salesperson and their intake on their shift', async ({ admin, sales, make, run }) => {
    const product = await make.product();
    await sales.post('/api/inventory/daily', { date: today, items: [{ product_id: product.id, stock_received: 7 }] });

    const res = await admin.get(`/api/inventory/daily/${today}/aggregate`);
    expect(res.status).toBe(200);
    const morning = (res.body.shifts as any[]).find((s) => s.shift_id === run.salesperson!.shiftId);
    expect(morning.user_names).toContain(run.salesperson!.username);

    const row = (res.body.products as any[]).find((p) => p.product_id === product.id);
    expect(row).toBeTruthy();
    const shift = row.shifts.find((s: any) => s.shift_name === morning.shift_name);
    expect(shift.intake).toBe(7);
  });

  test('the shifts summary lists every shift with its items', async ({ admin }) => {
    const res = await admin.get(`/api/inventory/daily/${today}/shifts-summary`);
    expect(res.status).toBe(200);
    expect(Object.keys(res.body)).toEqual(expect.arrayContaining(['Morning', 'Midday', 'Evening']));
    expect(Array.isArray(res.body.Morning.items)).toBe(true);
  });

  test('the range aggregate totals intake and includes purchase price and profit', async ({ admin, sales, make }) => {
    const product = await make.product();
    await admin.post('/api/rates', { product_id: product.id, purchase_price: 10, selling_price: 15, effective_date: today });
    await sales.post('/api/inventory/daily', { date: today, items: [{ product_id: product.id, stock_received: 4 }] });
    const res = await admin.get(`/api/inventory/range/aggregate?startDate=${today}&endDate=${today}`);
    expect(res.status).toBe(200);
    const row = (res.body.products as any[]).find((p) => p.product_id === product.id);
    expect(row.total_intake).toBe(4);
    expect(row).toHaveProperty('purchase_price');
    expect(row).toHaveProperty('total_profit');
  });

  test('a salesperson sees only their own shift rows, with no purchase price', async ({ sales, make }) => {
    const product = await make.product();
    await sales.post('/api/inventory/daily', { date: today, items: [{ product_id: product.id, stock_received: 1 }] });
    const rows = (await sales.get(`/api/inventory/daily/${today}`)).body as any[];
    expect(JSON.stringify(rows)).not.toContain('purchase_price');
  });
});
