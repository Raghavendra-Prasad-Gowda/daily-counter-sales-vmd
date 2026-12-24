import crypto from 'node:crypto';
import { test, expect } from '../src/fixtures';
import { Api } from '../src/api';
import { istDate } from '../src/dates';

const isolatedDay = () => istDate(-(3650 + crypto.randomInt(0, 30000)));
const item = (body: any, productId: number) => (body.items as any[]).find((i) => i.id === productId);

/** A throwaway salesperson with NO shift, signed in. Costs one login. Deactivated afterwards if it has records. */
async function salespersonWithoutShift(admin: Api, run: any, onCleanup: (u: () => Promise<unknown>) => void) {
  const username = `E2E-${run.runId}-noshift-${crypto.randomBytes(3).toString('hex')}`;
  const password = `E2e-${run.runId}-Pw1`;
  const reg = await admin.post('/api/auth/register', { username, password, role: 'salesperson' });
  expect(reg.status, JSON.stringify(reg.body)).toBe(201);
  const id = ((await admin.get('/api/users')).body as any[]).find((u) => u.username === username).id;
  onCleanup(async () => {
    const del = await admin.del(`/api/users/${id}`);
    if (del.status !== 200) await admin.put(`/api/users/${id}`, { is_active: false });
  });
  const login = await Api.login(username, password);
  expect(login.status).toBe(200);
  const api = await Api.create(login.body.accessToken);
  onCleanup(() => api.dispose());
  return { id, username, api };
}

const entry = (api: Api, customerId: number, body: Record<string, unknown> = {}) =>
  api.post(`/api/sales-credit/customers/${customerId}/entries`, { type: 'CREDIT_GIVEN', amount: 100, ...body });

test.describe('Salesperson access is re-checked on every request', () => {
  test('a deactivated salesperson, or one who is no longer a salesperson, is refused with the token they already hold', async ({ admin, superAdmin, run, onCleanup }) => {
    // One sign-in (login is limited to 20/hour/IP): deactivate, reactivate, then change the role, all with the same token.
    const sp = await salespersonWithoutShift(admin, run, onCleanup);
    expect((await sp.api.get('/api/sales-credit/customers')).status).toBe(200);
    expect((await admin.put(`/api/users/${sp.id}`, { is_active: false })).status).toBe(200);
    expect((await sp.api.get('/api/sales-credit/customers')).status).toBe(403);
    expect((await admin.put(`/api/users/${sp.id}`, { is_active: true })).status).toBe(200);
    expect((await sp.api.get('/api/sales-credit/customers')).status).toBe(200);
    expect((await superAdmin.put(`/api/users/${sp.id}`, { role: 'admin' })).status).toBe(200);
    expect((await sp.api.get('/api/sales-credit/customers')).status).toBe(403);
  });

  test('there is no edit, delete or customer-changing route under /api/sales-credit', async ({ sales }) => {
    const calls: Array<['put' | 'del' | 'post', string]> = [
      ['put', '/api/sales-credit/customers/1/entries/1'],
      ['del', '/api/sales-credit/customers/1/entries/1'],
      ['post', '/api/sales-credit/customers'],
      ['put', '/api/sales-credit/customers/1'],
      ['del', '/api/sales-credit/customers/1'],
    ];
    for (const [method, url] of calls) expect((await (sales as any)[method](url, {})).status, `${method} ${url}`).toBe(404);
  });
});

test.describe('Salesperson entries: attribution and shared limits', () => {
  test('a payment is dated today, attributed to the salesperson and audited with source salesperson', async ({ sales, superAdmin, make, run }) => {
    const customer = await make.customer();
    await entry(sales, customer.id, { amount: 300 });
    const res = await entry(sales, customer.id, { type: 'PAYMENT', amount: 200, payment_mode: 'CASH' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({ type: 'PAYMENT', amount: 200, signed_amount: -200, payment_mode: 'CASH', entry_date: istDate(), created_by: run.salesperson!.id });
    const logs = (await superAdmin.get(`/api/audit-logs?userId=${run.salesperson!.id}&limit=50`)).body.data as any[];
    const parsed = logs.map((l) => (typeof l.new_values === 'string' ? JSON.parse(l.new_values) : l.new_values));
    expect(parsed.some((v) => v?.source === 'salesperson' && v.type === 'PAYMENT' && v.amount === 200 && v.customer_id === customer.id)).toBe(true);
  });

  test('the duplicate check only looks at the caller\'s own recent entries', async ({ sales, shiftUsers, make }) => {
    test.skip(!shiftUsers, 'needs the Midday salesperson');
    const customer = await make.customer();
    const body = { amount: 77 };
    expect((await entry(sales, customer.id, body)).status).toBe(201);
    expect((await entry(shiftUsers!.midday, customer.id, body)).status).toBe(201);
    expect((await entry(sales, customer.id, body)).status).toBe(409);
  });
});

test.describe('A salesperson without a shift', () => {
  // One sign-in for the whole group (login is limited to 20/hour/IP): the three rules below share one throwaway account.
  test('stock goes in the 5 AM column, only a day lock stops them, credit follows the same lock, and the credit split sorts them after the shifts', async ({ day, admin, run, make, onCleanup }) => {
    const sp = await salespersonWithoutShift(admin, run, onCleanup);
    const save = (api: Api, fields: Record<string, unknown>) =>
      api.post('/api/inventory/daily', { date: day.date, items: [{ product_id: day.product.id, ...fields }], finalize: false });
    expect((await save(sp.api, { stock_received: 6 })).status).toBe(200);
    const rows = (await sp.api.get(`/api/inventory/daily/${day.date}`)).body as any[];
    expect(rows.find((r) => r.product_id === day.product.id).shift_field).toBe('stock_5am');

    // Customer credit dated on that day is open until the day is locked.
    const customer = await make.customer();
    expect((await entry(sp.api, customer.id, { amount: 10, entry_date: day.date })).status).toBe(201);

    expect((await admin.post(`/api/inventory/lock/${day.date}`)).status).toBe(200);
    const blocked = await save(sp.api, { stock_received: 7 });
    expect(blocked.status).toBe(403);
    expect(blocked.body.message).toMatch(/locked by admin/i);
    expect((await entry(sp.api, customer.id, { amount: 11, entry_date: day.date })).status).toBe(403);
    expect((await save(admin, { stock_received: 1 })).status).toBe(200);
    const shiftLocks = (await admin.get(`/api/inventory/lock/shift-lock/${day.date}`)).body;
    expect(JSON.stringify(shiftLocks)).not.toContain('"is_locked":true'); // an admin save never locks a shift

    // Credit split: after the shifts, before Admin; a quiet day lists everyone with zeros.
    const res = await admin.get(`/api/customers/daily-summary/by-salesperson?date=${isolatedDay()}`);
    expect(res.status).toBe(200);
    const keys = (res.body.columns as any[]).map((c) => c.key);
    expect(keys.at(-1)).toBe('admin');
    expect(keys.indexOf(String(sp.id))).toBeGreaterThan(keys.indexOf(String(run.salesperson!.id)));
    expect(keys.indexOf(String(sp.id))).toBeLessThan(keys.length - 1);
    expect(res.body.rows).toEqual([]);
    expect((res.body.columns as any[]).every((c) => c.credit_given === 0 && c.recovered === 0)).toBe(true);
    expect(res.body.totals).toMatchObject({ credit_given: 0, recovered: 0, customers: 0 });
  });
});

test.describe('Admin edits and report openings', () => {
  test('an admin can edit a finalised shift\'s day and the shift stays as it was', async ({ day, admin }) => {
    await day.save(day.morning, { stock_received: 20, night_stock: 5 }, true);
    const before = JSON.stringify((await admin.get(`/api/inventory/lock/shift-lock/${day.date}`)).body);
    const res = await admin.post('/api/inventory/daily', { date: day.date, items: [{ product_id: day.product.id, stock_received: 1, night_stock: 0 }] });
    expect(res.status).toBe(200);
    expect(JSON.stringify((await admin.get(`/api/inventory/lock/shift-lock/${day.date}`)).body)).toBe(before);
  });

  test('the next day opens with the last shift\'s closing stock, and a range uses the FIRST day\'s opening only', async ({ day, admin }) => {
    await day.save(day.morning, { stock_received: 20, night_stock: 5 }, true);
    await day.save(day.midday, { stock_received: 10, night_stock: 6 }, true);
    await day.save(day.evening, { stock_received: 8, night_stock: 3 }, true);
    // The next day shows up once someone records stock on it; its opening is the 3 left by the Evening shift.
    await day.morning.post('/api/inventory/daily', { date: day.nextDate, items: [{ product_id: day.product.id, stock_received: 4 }], finalize: false });
    const next = item((await admin.get(`/api/reports/daily/${day.nextDate}`)).body, day.product.id);
    expect(next).toMatchObject({ opening_stock: 3, stock_5am: 4, total_flow: 7 });
    const range = item((await admin.get(`/api/reports/daily/${day.date}/${day.nextDate}`)).body, day.product.id);
    // The first day had no opening of its own; the next day's 3 must not be added in again, and only the
    // LAST day's last-shift closing (none yet) counts: 20 + 10 + 8 in play on day one, 4 on day two.
    expect(range).toMatchObject({ opening_stock: null, stock_5am: 24, stock_12pm: 10, stock_3pm: 8, night_stock: 0, total_flow: 42, sold_qty: 42 });
  });

  test('a product with no rate on the date is still reported, priced at zero', async ({ admin, make }) => {
    const product = await make.product(); // its default rate starts today, so a far-past day has none
    const date = isolatedDay();
    const save = await admin.post('/api/inventory/daily', { date, items: [{ product_id: product.id, stock_received: 5, night_stock: 1 }] });
    expect(save.status, JSON.stringify(save.body)).toBe(200);
    const row = item((await admin.get(`/api/reports/daily/${date}`)).body, product.id);
    expect(row).toMatchObject({ price: 0, total_sales: 0, total_profit: 0, purchase_price: 0 });
    // The quantity is still reported: only the money is missing.
    expect(row.total_flow - row.night_stock).toBe(row.sold_qty);
    expect(row.sold_qty).toBeGreaterThan(0);
  });
});

test.describe('Products without a category', () => {
  test('the admin day view groups them under Other, last', async ({ admin, superAdmin, sales, make }) => {
    const created = await admin.post('/api/products', { name: make.name('nocat'), unit: 'Liters' });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const product = created.body;
    try {
      const date = isolatedDay();
      const back = new Date(Date.parse(`${date}T00:00:00Z`) - 5 * 86_400_000).toISOString().slice(0, 10);
      expect((await superAdmin.post('/api/rates', { product_id: product.id, purchase_price: 5, selling_price: 8, effective_date: back })).status).toBe(201);
      // A past day is closed to salespersons until an admin unlocks it.
      expect((await admin.post(`/api/inventory/lock/${date}`)).status).toBe(200);
      expect((await admin.del(`/api/inventory/lock/${date}`)).status).toBe(200);
      expect((await sales.post('/api/inventory/daily', { date, items: [{ product_id: product.id, stock_received: 2, night_stock: 1 }] })).status).toBe(200);
      const row = ((await admin.get(`/api/inventory/daily/${date}/aggregate`)).body.products as any[]).find((p) => p.product_id === product.id);
      expect(row).toMatchObject({ category: 'Other', category_order: 999 });
    } finally {
      await admin.del(`/api/products/${product.id}`);
    }
  });
});

test.describe('Entry sheet and credit summary edge cases', () => {
  test('a product with no rate on the date is not offered on the entry sheet', async ({ sales, make }) => {
    const product = await make.product(); // its default rate starts today, so a far-past day has none
    const rows = (await sales.get(`/api/inventory/daily/${isolatedDay()}`)).body as any[];
    expect(rows.find((r) => r.product_id === product.id)).toBeUndefined();
    const today = (await sales.get(`/api/inventory/daily/${istDate()}`)).body as any[];
    expect(today.find((r) => r.product_id === product.id)).toBeDefined();
  });

  test('a salesperson who was deactivated after recording credit still has a column in the split, flagged inactive', async ({ admin, make, run, onCleanup }) => {
    const sp = await salespersonWithoutShift(admin, run, onCleanup);
    const customer = await make.customer();
    expect((await entry(sp.api, customer.id, { amount: 80 })).status).toBe(201);
    expect((await admin.put(`/api/users/${sp.id}`, { is_active: false })).status).toBe(200);
    const res = await admin.get(`/api/customers/daily-summary/by-salesperson?date=${istDate()}`);
    expect(res.status).toBe(200);
    const column = (res.body.columns as any[]).find((c) => c.key === String(sp.id));
    expect(column).toMatchObject({ name: sp.username, is_active: false, credit_given: 80, customers: 1 });
    expect((res.body.columns as any[]).at(-1).key).toBe('admin');
  });
});
