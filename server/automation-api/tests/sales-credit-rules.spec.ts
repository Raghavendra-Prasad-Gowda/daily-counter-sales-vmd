import { test, expect, openDay } from '../src/fixtures';
import { istDate } from '../src/dates';

const today = istDate();
const url = (id: number) => `/api/sales-credit/customers/${id}/entries`;
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** A random far-past day. Past days are closed to salespersons, so open it with openDay() first. */
const pastOpenDay = () => istDate(-(3650 + Math.floor(Math.random() * 30000)));

test.describe('Salesperson customer list and ledger', () => {
  test('rows carry only id, name, mobile and balance; search and paging work', async ({ sales, make }) => {
    const customer = await make.customer();
    const res = await sales.get(`/api/sales-credit/customers?search=${encodeURIComponent(customer.name)}`);
    expect(res.status).toBe(200);
    expect(res.body.customers).toHaveLength(1);
    expect(Object.keys(res.body.customers[0]).sort()).toEqual(['balance', 'id', 'mobile', 'name']);
    expect(res.body.customers[0]).toMatchObject({ id: customer.id, balance: 0 });

    const upper = await sales.get(`/api/sales-credit/customers?search=${encodeURIComponent(customer.name.toUpperCase())}`);
    expect(upper.body.customers.map((c: any) => c.id)).toEqual([customer.id]);
    const one = await sales.get('/api/sales-credit/customers?limit=1');
    expect(one.body.customers).toHaveLength(1);
    expect(one.body.pagination.limit).toBe(1);
  });

  test('customers appear in the order the admin set, and a salesperson cannot reorder', async ({ sales, admin, make }) => {
    const a = await make.customer();
    const b = await make.customer();
    await admin.patch('/api/customers/reorder', { customerIds: [b.id, a.id] });
    const order = async () => {
      const first = await sales.get('/api/sales-credit/customers?limit=100');
      const last = await sales.get(`/api/sales-credit/customers?limit=100&page=${first.body.pagination.totalPages}`);
      return (last.body.customers as any[]).map((c) => c.id).filter((id) => id === a.id || id === b.id);
    };
    expect(await order()).toEqual([b.id, a.id]);
    expect((await sales.patch('/api/customers/reorder', { customerIds: [a.id, b.id] })).status).toBe(403);
  });

  test('the ledger is the admin payload with a reduced customer and the same running balances and filters', async ({ sales, make, admin }) => {
    const customer = await make.customer();
    await sales.post(url(customer.id), { type: 'CREDIT_GIVEN', amount: 100, note: 'milk' });
    await sales.post(url(customer.id), { type: 'PAYMENT', amount: 30, payment_mode: 'UPI' });
    const res = await sales.get(`/api/sales-credit/customers/${customer.id}/ledger`);
    expect(res.status).toBe(200);
    expect(res.body.customer).toEqual({ id: customer.id, name: customer.name, mobile: customer.mobile });
    expect(res.body.balance).toBe(70);
    expect(res.body.entries.map((e: any) => e.running_balance)).toEqual([70, 100]);
    const filtered = await sales.get(`/api/sales-credit/customers/${customer.id}/ledger?type=PAYMENT`);
    expect(filtered.body.entries).toHaveLength(1);
    expect(filtered.body.balance).toBe(70);
    expect((await sales.get(`/api/sales-credit/customers/${customer.id}/ledger?type=BOGUS`)).status).toBe(400);
    // The admin sees the same entries, recorded by this salesperson.
    const adminView = (await admin.get(`/api/customers/${customer.id}/ledger`)).body;
    expect(adminView.entries.map((e: any) => e.id)).toEqual(res.body.entries.map((e: any) => e.id));
    expect(adminView.entries[0].created_by_name).toBeTruthy();
  });

  test('an unknown, malformed or deleted customer is 404 / 400 / 404', async ({ sales, admin, make }) => {
    expect((await sales.get('/api/sales-credit/customers/99999999/ledger')).status).toBe(404);
    expect((await sales.get('/api/sales-credit/customers/abc/ledger')).status).toBe(400);
    const customer = await make.customer();
    await admin.del(`/api/customers/${customer.id}`);
    expect((await sales.get(`/api/sales-credit/customers/${customer.id}/ledger`)).status).toBe(404);
    const post = await sales.post(url(customer.id), { type: 'CREDIT_GIVEN', amount: 5 });
    expect(post.status).toBe(400);
    expect(post.body.message).toBe('Customer is deleted. Restore the customer first.');
    await admin.patch(`/api/customers/${customer.id}/restore`);
  });
});

test.describe('Salesperson entry rules', () => {
  test('type, amount, payment mode and note are validated', async ({ sales, make }) => {
    const customer = await make.customer();
    const u = url(customer.id);
    expect((await sales.post(u, { type: 'OPENING', amount: 5 })).status).toBe(400);
    expect((await sales.post(u, { type: 'REVERSAL', amount: 5 })).status).toBe(400);
    expect((await sales.post(u, { type: 'CREDIT_GIVEN', amount: 0 })).status).toBe(400);
    expect((await sales.post(u, { type: 'CREDIT_GIVEN', amount: -5 })).status).toBe(400);
    expect((await sales.post(u, { type: 'CREDIT_GIVEN' })).status).toBe(400);
    expect((await sales.post(u, { type: 'PAYMENT', amount: 5, payment_mode: 'BARTER' })).status).toBe(400);
    expect((await sales.post(u, { type: 'CREDIT_GIVEN', amount: 5, note: 'x'.repeat(2001) })).status).toBe(400);
    const modeOnCredit = await sales.post(u, { type: 'CREDIT_GIVEN', amount: 5, payment_mode: 'CASH' });
    expect(modeOnCredit.status).toBe(400);
    expect(modeOnCredit.body.message).toMatch(/payment mode applies to payments only/i);
    const noMode = await sales.post(u, { type: 'PAYMENT', amount: 5 });
    expect(noMode.status).toBe(400);
    expect(noMode.body.message).toMatch(/payment mode is required/i);
    // Every refusal left the ledger untouched.
    expect((await sales.get(`/api/sales-credit/customers/${customer.id}/ledger`)).body).toMatchObject({ balance: 0, entries: [] });
  });

  test('a payment cannot carry products', async ({ sales, make }) => {
    const customer = await make.customer();
    const product = await make.product();
    expect((await sales.post(url(customer.id), { type: 'CREDIT_GIVEN', amount: 50 })).status).toBe(201);
    const res = await sales.post(url(customer.id), { type: 'PAYMENT', amount: 20, payment_mode: 'UPI', products: [{ product_id: product.id, quantity: 1 }] });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/products apply to credit entries only/i);
    expect((await sales.get(`/api/sales-credit/customers/${customer.id}/ledger`)).body.balance).toBe(50);
  });

  test('allow_excess on a credit and the removed product_ids form are refused', async ({ sales, make }) => {
    const customer = await make.customer();
    const product = await make.product();
    expect((await sales.post(url(customer.id), { type: 'CREDIT_GIVEN', amount: 5, allow_excess: true })).status).toBe(400);
    expect((await sales.post(url(customer.id), { type: 'CREDIT_GIVEN', amount: 6, product_ids: [product.id] })).status).toBe(400);
    expect((await sales.post(url(customer.id), { type: 'CREDIT_GIVEN', amount: 7, created_by: 1 })).status).toBe(400);
  });

  test('a credit carries products with quantities, shown to the admin', async ({ sales, admin, make }) => {
    const customer = await make.customer();
    const product = await make.product();
    const res = await sales.post(url(customer.id), { type: 'CREDIT_GIVEN', amount: 45, products: [{ product_id: product.id, quantity: 3 }] });
    expect(res.status).toBe(201);
    const entry = (await admin.get(`/api/customers/${customer.id}/ledger`)).body.entries[0];
    expect(entry.products).toHaveLength(1);
    expect(Number(entry.products[0].quantity)).toBe(3);
    expect(entry.created_by_name).toBeTruthy();
    const inactive = await make.product();
    await admin.del(`/api/products/${inactive.id}`);
    expect((await sales.post(url(customer.id), { type: 'CREDIT_GIVEN', amount: 9, products: [{ product_id: inactive.id }] })).status).toBe(400);
  });

  test('an identical entry within a minute is refused as a duplicate', async ({ sales, make }) => {
    const customer = await make.customer();
    expect((await sales.post(url(customer.id), { type: 'CREDIT_GIVEN', amount: 12.5 })).status).toBe(201);
    const again = await sales.post(url(customer.id), { type: 'CREDIT_GIVEN', amount: 12.5 });
    expect(again.status).toBe(409);
    // A different amount, or a different type, is a different entry.
    expect((await sales.post(url(customer.id), { type: 'CREDIT_GIVEN', amount: 13 })).status).toBe(201);
    expect((await sales.post(url(customer.id), { type: 'PAYMENT', amount: 12.5, payment_mode: 'CASH' })).status).toBe(201);
  });

  test('a backdated entry keeps its date; the entry is dated today by default', async ({ sales, make, admin }) => {
    const customer = await make.customer();
    const def = await sales.post(url(customer.id), { type: 'CREDIT_GIVEN', amount: 21 });
    expect(String(def.body.entry_date).slice(0, 10)).toBe(today);
    // Yesterday is usually locked already (startup and the 1 AM auto-lock), and a locked day refuses salesperson
    // credit: backdate to an isolated far-past day that nobody locks instead.
    const past = pastOpenDay();
    await openDay(admin, past);
    const back = await sales.post(url(customer.id), { type: 'CREDIT_GIVEN', amount: 22, entry_date: past });
    expect(back.status, JSON.stringify(back.body)).toBe(201);
    expect(String(back.body.entry_date).slice(0, 10)).toBe(past);
  });

  test('a payment dated before the credit it settles is excess at that date', async ({ sales, make, admin }) => {
    const customer = await make.customer();
    const day = pastOpenDay();
    await openDay(admin, day);
    await openDay(admin, addDays(day, -2));
    const credit = await sales.post(url(customer.id), { type: 'CREDIT_GIVEN', amount: 50, entry_date: day });
    expect(credit.status, JSON.stringify(credit.body)).toBe(201);
    const early = await sales.post(url(customer.id), { type: 'PAYMENT', amount: 20, payment_mode: 'CASH', entry_date: addDays(day, -2) });
    expect(early.status).toBe(400);
    expect(early.body.message).toBe('Payment exceeds the amount owed by this customer');
  });
});

test.describe('Locks close the salesperson\'s credit entries', () => {
  test('a day lock refuses entries for that date, even a past one; unlocking reopens', async ({ day, admin, make }) => {
    const customer = await make.customer();
    const entry = { type: 'CREDIT_GIVEN', amount: 31, entry_date: day.date };
    expect((await admin.post(`/api/inventory/lock/${day.date}`)).status).toBe(200);
    const refused = await day.morning.post(url(customer.id), entry);
    expect(refused.status).toBe(403);
    expect((await admin.del(`/api/inventory/lock/${day.date}`)).status).toBe(200);
    expect((await day.morning.post(url(customer.id), entry)).status).toBe(201);
  });

  test('a credit lock on the salesperson\'s own shift closes it for them only', async ({ day, admin, make }) => {
    const customer = await make.customer();
    const lock = `/api/inventory/lock/shift-lock/${day.date}/${day.shifts.morning}?scope=credit`;
    expect((await admin.post(lock)).status).toBe(200);
    expect((await day.morning.post(url(customer.id), { type: 'CREDIT_GIVEN', amount: 32, entry_date: day.date })).status).toBe(403);
    // Another shift's salesperson is not affected.
    expect((await day.midday.post(url(customer.id), { type: 'CREDIT_GIVEN', amount: 33, entry_date: day.date })).status).toBe(201);
    expect((await admin.del(lock)).status).toBe(200);
    expect((await day.morning.post(url(customer.id), { type: 'CREDIT_GIVEN', amount: 34, entry_date: day.date })).status).toBe(201);
  });

  test('a stock-only lock does not close credit entries', async ({ day, admin, make }) => {
    const customer = await make.customer();
    const lock = `/api/inventory/lock/shift-lock/${day.date}/${day.shifts.morning}?scope=stock`;
    expect((await admin.post(lock)).status).toBe(200);
    expect((await day.morning.post(url(customer.id), { type: 'CREDIT_GIVEN', amount: 35, entry_date: day.date })).status).toBe(201);
    await admin.del(lock);
  });

  test('finalising the shift closes both stock and credit; an admin can still enter for the customer', async ({ day, admin, make }) => {
    const customer = await make.customer();
    await day.save(day.morning, { stock_received: 1 }, true);
    expect((await day.morning.post(url(customer.id), { type: 'CREDIT_GIVEN', amount: 36, entry_date: day.date })).status).toBe(403);
    expect((await admin.post(`/api/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 36, entry_date: day.date })).status).toBe(201);
  });
});

test.describe('Salesperson daily summary', () => {
  test('only their own credit and payments are counted; other customers\' entries by others are left out', async ({ sales, admin, make }) => {
    const mine = await make.customer();
    const theirs = await make.customer();
    await sales.post(url(mine.id), { type: 'CREDIT_GIVEN', amount: 40 });
    await sales.post(url(mine.id), { type: 'PAYMENT', amount: 10, payment_mode: 'UPI' });
    await admin.post(`/api/customers/${mine.id}/entries`, { type: 'CREDIT_GIVEN', amount: 1000 });
    await admin.post(`/api/customers/${theirs.id}/entries`, { type: 'CREDIT_GIVEN', amount: 55 });

    const res = await sales.get(`/api/sales-credit/daily-summary?date=${today}&limit=100`);
    expect(res.status).toBe(200);
    const row = (res.body.rows as any[]).find((r) => r.customer_id === mine.id);
    expect(row).toMatchObject({ credit_given: 40, recovered: 10, balance_owed: 1030 });
    expect((res.body.rows as any[]).some((r) => r.customer_id === theirs.id)).toBe(false);
  });

  test("total outstanding counts only the salesperson's own unpaid credit", async ({ sales, admin, make }) => {
    const total = async () => (await sales.get('/api/sales-credit/daily-summary')).body.total_outstanding as number;
    const customer = await make.customer();
    const before = await total();
    await admin.post(`/api/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 1000 });
    expect(await total()).toBeCloseTo(before, 2);
    await sales.post(url(customer.id), { type: 'CREDIT_GIVEN', amount: 40 });
    await sales.post(url(customer.id), { type: 'PAYMENT', amount: 10, payment_mode: 'UPI' });
    expect(await total()).toBeCloseTo(before + 30, 2);
    expect((await sales.get('/api/sales-credit/daily-summary')).body.total_advance).toBe(0);
  });

  test('views add products / payment modes, and the date rules match the admin summary', async ({ sales, make }) => {
    const customer = await make.customer();
    const product = await make.product();
    await sales.post(url(customer.id), { type: 'CREDIT_GIVEN', amount: 18, products: [{ product_id: product.id, quantity: 2 }] });
    await sales.post(url(customer.id), { type: 'PAYMENT', amount: 5, payment_mode: 'UPI' });
    const credit = (await sales.get(`/api/sales-credit/daily-summary?view=credit&limit=100`)).body;
    const crow = (credit.rows as any[]).find((r) => r.customer_id === customer.id);
    expect(crow.products).toHaveLength(1);
    expect(crow.added_by).toHaveLength(1);
    const recovery = (await sales.get(`/api/sales-credit/daily-summary?view=recovery&limit=100`)).body;
    expect((recovery.rows as any[]).find((r) => r.customer_id === customer.id).payment_modes).toEqual(['UPI']);
    for (const qs of ['view=bogus', 'date=2026-1-1', `date=${istDate(2)}`]) {
      expect((await sales.get(`/api/sales-credit/daily-summary?${qs}`)).status, qs).toBe(400);
    }
  });

  test('a deleted customer is left out of the salesperson summary', async ({ sales, admin, make }) => {
    const customer = await make.customer();
    await sales.post(url(customer.id), { type: 'CREDIT_GIVEN', amount: 14 });
    await sales.post(url(customer.id), { type: 'PAYMENT', amount: 14, payment_mode: 'CASH' });
    await admin.del(`/api/customers/${customer.id}`);
    const res = (await sales.get(`/api/sales-credit/daily-summary?limit=100`)).body;
    expect((res.rows as any[]).some((r) => r.customer_id === customer.id)).toBe(false);
    await admin.patch(`/api/customers/${customer.id}/restore`);
  });
});
