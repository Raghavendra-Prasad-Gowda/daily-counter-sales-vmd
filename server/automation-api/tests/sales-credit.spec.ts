import { test, expect, openDay } from '../src/fixtures';
import { istDate } from '../src/dates';

const today = istDate();

test.describe('Customer credit (salesperson)', () => {
  test('a salesperson sees active customers with their balance', async ({ sales, admin, make }) => {
    const customer = await make.customer();
    await admin.post(`/api/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 25 });
    const res = await sales.get(`/api/sales-credit/customers?search=${encodeURIComponent(customer.name)}`);
    expect(res.status).toBe(200);
    const row = (res.body.customers as any[]).find((c) => c.id === customer.id);
    expect(row).toEqual({ id: customer.id, name: customer.name, mobile: customer.mobile, balance: 25 });
  });

  test('a salesperson records a credit and a payment for today', async ({ sales, make }) => {
    const customer = await make.customer();
    const credit = await sales.post(`/api/sales-credit/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 80 });
    expect(credit.status).toBe(201);
    expect(credit.body.entry_date).toBe(today);
    const pay = await sales.post(`/api/sales-credit/customers/${customer.id}/entries`, { type: 'PAYMENT', amount: 30, payment_mode: 'CASH' });
    expect(pay.status).toBe(201);

    const ledger = await sales.get(`/api/sales-credit/customers/${customer.id}/ledger`);
    expect(ledger.status).toBe(200);
    expect(ledger.body.balance).toBe(50);
    expect(ledger.body.customer).toEqual({ id: customer.id, name: customer.name, mobile: customer.mobile });
  });

  test('a payment must say how it was paid', async ({ sales, make }) => {
    const customer = await make.customer();
    const res = await sales.post(`/api/sales-credit/customers/${customer.id}/entries`, { type: 'PAYMENT', amount: 5 });
    expect(res.status).toBe(400);
  });

  test('an entry cannot be dated in the future', async ({ sales, make }) => {
    const customer = await make.customer();
    const res = await sales.post(`/api/sales-credit/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 5, entry_date: istDate(2) });
    expect(res.status).toBe(400);
  });

  test('the body is strict: fields a salesperson must not set are rejected', async ({ sales, make, run }) => {
    const customer = await make.customer();
    const res = await sales.post(`/api/sales-credit/customers/${customer.id}/entries`, {
      type: 'CREDIT_GIVEN',
      amount: 5,
      created_by: 1,
    });
    expect(res.status).toBe(400);
    void run;
  });

  test("a salesperson edits and deletes their own entry of today", async ({ sales, make }) => {
    const customer = await make.customer();
    const entry = await sales.post(`/api/sales-credit/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 15 });
    expect(entry.status).toBe(201);
    const path = `/api/sales-credit/customers/${customer.id}/entries/${entry.body.id}`;
    const edited = await sales.put(path, { amount: 12 });
    expect(edited.status).toBe(200);
    expect(edited.body.amount).toBe(12);
    const ledger = (await sales.get(`/api/sales-credit/customers/${customer.id}/ledger`)).body;
    expect(ledger.entries.map((e: any) => [e.id, e.can_edit])).toEqual([[entry.body.id, true]]);
    expect((await sales.del(path)).status).toBe(200);
    expect((await sales.get(`/api/sales-credit/customers/${customer.id}/ledger`)).body.balance).toBe(0);
  });

  test('a salesperson moves their entry to another date only when both dates are open', async ({ sales, admin, make }) => {
    const customer = await make.customer();
    const base = `/api/sales-credit/customers/${customer.id}/entries`;
    const entry = await sales.post(base, { type: 'CREDIT_GIVEN', amount: 15 });
    expect(entry.status).toBe(201);
    // A random far-past day: auto-locked until the admin opens it.
    const past = istDate(-(3650 + Math.floor(Math.random() * 30000)));
    const path = `${base}/${entry.body.id}`;
    expect((await sales.put(path, { entry_date: past })).status).toBe(403);
    await openDay(admin, past);
    const moved = await sales.put(path, { entry_date: past });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    expect(String(moved.body.entry_date).slice(0, 10)).toBe(past);
    expect((await sales.put(path, { entry_date: istDate(1) })).status).toBe(400);
  });

  test("a salesperson cannot change an admin's entry or use the admin routes", async ({ sales, admin, make }) => {
    const customer = await make.customer();
    const entry = await admin.post(`/api/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 15 });
    expect(entry.status).toBe(201);
    const path = `/api/sales-credit/customers/${customer.id}/entries/${entry.body.id}`;
    expect((await sales.put(path, { amount: 1 })).status).toBe(403);
    expect((await sales.del(path)).status).toBe(403);
    const adminRoute = await sales.del(`/api/customers/${customer.id}/entries/${entry.body.id}`);
    expect(adminRoute.status).toBe(403);
    expect(adminRoute.body.message).toBe('Require Admin Role!');
    // The entry is untouched.
    expect((await sales.get(`/api/sales-credit/customers/${customer.id}/ledger`)).body.balance).toBe(15);
  });

  test('a deleted customer is gone for the salesperson', async ({ sales, admin, make }) => {
    const customer = await make.customer();
    expect((await admin.del(`/api/customers/${customer.id}`)).status).toBe(200);
    const res = await sales.get(`/api/sales-credit/customers/${customer.id}/ledger`);
    expect(res.status).toBe(404);
    const list = await sales.get(`/api/sales-credit/customers?search=${encodeURIComponent(customer.name)}`);
    expect((list.body.customers as any[]).some((c) => c.id === customer.id)).toBe(false);
    await admin.patch(`/api/customers/${customer.id}/restore`);
  });

  test('a payment above what is owed is refused unless the salesperson confirms the advance', async ({ sales, make }) => {
    const customer = await make.customer();
    await sales.post(`/api/sales-credit/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 40 });
    const refused = await sales.post(`/api/sales-credit/customers/${customer.id}/entries`, { type: 'PAYMENT', amount: 100, payment_mode: 'CASH' });
    expect(refused.status).toBe(400);
    expect(refused.body.message).toBe('Payment exceeds the amount owed by this customer');
    const kept = await sales.post(`/api/sales-credit/customers/${customer.id}/entries`, { type: 'PAYMENT', amount: 100, payment_mode: 'CASH', allow_excess: true });
    expect(kept.status).toBe(201);
    expect((await sales.get(`/api/sales-credit/customers/${customer.id}/ledger`)).body.balance).toBe(-60);
  });

  test('the daily summary shows only the entries this salesperson recorded; the admin sees both', async ({ sales, admin, make, run }) => {
    const customer = await make.customer();
    await admin.post(`/api/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 11 });
    await sales.post(`/api/sales-credit/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 22 });

    const mine = await sales.get(`/api/sales-credit/daily-summary?date=${today}&view=credit&limit=100`);
    expect(mine.status).toBe(200);
    const mineRow = (mine.body.rows as any[]).find((r) => r.customer_id === customer.id);
    expect(mineRow.credit_given).toBe(22);
    expect(mineRow.balance_owed).toBe(33);
    expect(mineRow.added_by).toEqual([run.salesperson!.username]);

    const all = await admin.get(`/api/customers/daily-summary?date=${today}&view=credit&limit=100`);
    const adminRow = (all.body.rows as any[]).find((r) => r.customer_id === customer.id);
    expect(adminRow.credit_given).toBe(33);
    expect(adminRow.added_by).toHaveLength(2);
  });

  test('the admin credit split by salesperson lists this salesperson and the admin', async ({ sales, admin, make, run }) => {
    const customer = await make.customer();
    await sales.post(`/api/sales-credit/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 22 });
    const res = await admin.get(`/api/customers/daily-summary/by-salesperson?date=${today}`);
    expect(res.status).toBe(200);
    const col = (res.body.columns as any[]).find((c) => c.user_id === run.salesperson!.id);
    expect(col.name).toBe(run.salesperson!.username);
    expect(col.credit_given).toBeGreaterThanOrEqual(22);
    expect((res.body.columns as any[]).some((c) => c.key === 'admin')).toBe(true);
  });
  test('the credit report is the salesperson\'s own month: their credit and recoveries, never the admin\'s', async ({ sales, admin, make, run }) => {
    const customer = await make.customer();
    await admin.post(`/api/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 11 });
    await sales.post(`/api/sales-credit/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 70 });
    await sales.post(`/api/sales-credit/customers/${customer.id}/entries`, { type: 'PAYMENT', amount: 20, payment_mode: 'UPI' });

    const monthStart = `${today.slice(0, 7)}-01`;
    // created_by in the query cannot widen it to someone else's entries.
    const res = await sales.get(`/api/sales-credit/report?from=${monthStart}&to=${today}&limit=100&created_by=1`);
    expect(res.status).toBe(200);
    expect(res.body.from).toBe(monthStart);
    expect(res.body.to).toBe(today);
    expect(res.body.filter_options).toBeUndefined();
    const mine = (res.body.rows as any[]).filter((r) => r.customer_id === customer.id);
    expect(mine.map((r) => [r.type, r.amount, r.payment_mode]).sort()).toEqual([['CREDIT_GIVEN', 70, null], ['PAYMENT', 20, 'UPI']]);
    expect((res.body.rows as any[]).every((r) => r.created_by_name === run.salesperson!.username)).toBe(true);
    expect(res.body.totals.credit_given).toBeGreaterThanOrEqual(70);
    expect(res.body.totals.recovered).toBeGreaterThanOrEqual(20);
    expect(res.body.totals.entries).toBe(res.body.pagination.total);

    // The admin's report for the same range does include the admin's own credit.
    const adminRes = await admin.get(`/api/customers/report?from=${today}&to=${today}&limit=100`);
    expect((adminRes.body.rows as any[]).filter((r) => r.customer_id === customer.id)).toHaveLength(3);
  });

  test('the credit report defaults to today and pages its rows while totalling the whole range', async ({ sales, make }) => {
    const customer = await make.customer();
    await sales.post(`/api/sales-credit/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 5 });
    await sales.post(`/api/sales-credit/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 6 });
    const res = await sales.get('/api/sales-credit/report?limit=1');
    expect(res.status).toBe(200);
    expect(res.body.from).toBe(today);
    expect(res.body.to).toBe(today);
    expect(res.body.rows).toHaveLength(1);
    expect(res.body.pagination.limit).toBe(1);
    expect(res.body.totals.entries).toBeGreaterThanOrEqual(2);
  });

  test('the credit report refuses a bad, reversed or future range', async ({ sales }) => {
    expect((await sales.get('/api/sales-credit/report?from=01-02-2026')).status).toBe(400);
    expect((await sales.get(`/api/sales-credit/report?from=${today}&to=2020-01-01`)).status).toBe(400);
    expect((await sales.get(`/api/sales-credit/report?to=${istDate(2)}`)).status).toBe(400);
  });
});

test.describe('Bulk credit and recovery entry', () => {
  test('a salesperson saves several customers at once, all or nothing', async ({ sales, make }) => {
    const a = await make.customer();
    const b = await make.customer();
    const product = await make.product({ unit: 'Packets' });
    const bulk = (type: string, entries: Record<string, unknown>[]) => sales.post('/api/sales-credit/entries/bulk', { type, entries });
    const balance = async (id: number) => (await sales.get(`/api/sales-credit/customers/${id}/ledger`)).body.balance;

    const credit = await bulk('CREDIT_GIVEN', [
      { customer_id: a.id, amount: 100, products: [{ product_id: product.id, quantity: 2 }] },
      { customer_id: b.id, amount: 60, note: 'bulk' },
    ]);
    expect(credit.status).toBe(201);
    expect((credit.body.entries as any[]).map((e) => [e.customer_id, e.amount])).toEqual([[a.id, 100], [b.id, 60]]);

    // The second row overdraws: nothing is saved, and the reply says which customer.
    const rows = [
      { customer_id: a.id, amount: 40, payment_mode: 'CASH' },
      { customer_id: b.id, amount: 90, payment_mode: 'UPI' },
    ];
    const refused = await bulk('PAYMENT', rows);
    expect(refused.status).toBe(400);
    expect(refused.body.customer_id).toBe(b.id);
    expect(await balance(a.id)).toBe(100);

    expect((await bulk('PAYMENT', [rows[0], { ...rows[1], allow_excess: true }])).status).toBe(201);
    expect(await balance(a.id)).toBe(60);
    expect(await balance(b.id)).toBe(-30);

    const repeated = await bulk('PAYMENT', [rows[0]]);
    expect(repeated.status).toBe(409);
    expect(repeated.body.customer_id).toBe(a.id);
  });

  test('several products on one bulk row are saved, a blank quantity included', async ({ admin, make }) => {
    const customer = await make.customer();
    const first = await make.product({ unit: 'Packets' });
    const second = await make.product({ unit: 'Liters' });
    const saved = await admin.post('/api/customers/entries/bulk', {
      type: 'CREDIT_GIVEN',
      entries: [{ customer_id: customer.id, amount: 75, products: [{ product_id: first.id, quantity: 4 }, { product_id: second.id }] }],
    });
    expect(saved.status).toBe(201);
    const ledger = await admin.get(`/api/customers/${customer.id}/ledger`);
    const products = ledger.body.entries[0].products as { id: number; quantity: number | null }[];
    expect(products).toHaveLength(2);
    expect(products.find((p) => p.id === first.id)?.quantity).toBe(4);
    expect(products.find((p) => p.id === second.id)?.quantity).toBeNull();
  });

  test('the body is validated, and each route is for its own role', async ({ sales, admin, make }) => {
    const customer = await make.customer();
    const body = { type: 'CREDIT_GIVEN', entries: [{ customer_id: customer.id, amount: 5 }] };
    expect((await sales.post('/api/sales-credit/entries/bulk', { ...body, entries: [] })).status).toBe(400);
    expect((await sales.post('/api/sales-credit/entries/bulk', { ...body, entries: [...body.entries, ...body.entries] })).status).toBe(400);
    expect((await sales.post('/api/sales-credit/entries/bulk', { ...body, entry_date: istDate(2) })).status).toBe(400);
    expect((await sales.post('/api/sales-credit/entries/bulk', { type: 'PAYMENT', entries: body.entries })).status).toBe(400);
    expect((await sales.post('/api/customers/entries/bulk', body)).status).toBe(403);
    expect((await admin.post('/api/sales-credit/entries/bulk', body)).status).toBe(403);
    const saved = await admin.post('/api/customers/entries/bulk', { ...body, entry_date: istDate(-3) });
    expect(saved.status).toBe(201);
    expect(saved.body.entries[0].entry_date).toBe(istDate(-3));
  });
});
