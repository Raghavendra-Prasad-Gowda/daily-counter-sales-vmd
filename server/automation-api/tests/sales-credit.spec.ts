import { test, expect } from '../src/fixtures';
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

  test('a salesperson cannot edit or delete entries', async ({ sales, make }) => {
    const customer = await make.customer();
    const entry = await sales.post(`/api/sales-credit/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 15 });
    expect(entry.status).toBe(201);
    // No such routes for a salesperson, and the admin routes refuse them.
    expect((await sales.put(`/api/sales-credit/customers/${customer.id}/entries/${entry.body.id}`, { amount: 1 })).status).toBe(404);
    expect((await sales.del(`/api/sales-credit/customers/${customer.id}/entries/${entry.body.id}`)).status).toBe(404);
    const adminRoute = await sales.del(`/api/customers/${customer.id}/entries/${entry.body.id}`);
    expect(adminRoute.status).toBe(403);
    expect(adminRoute.body.message).toBe('Require Admin Role!');
    // The entry is untouched.
    const ledger = (await sales.get(`/api/sales-credit/customers/${customer.id}/ledger`)).body;
    expect(ledger.balance).toBe(15);
    expect(ledger.entries.map((e: any) => [e.id, e.amount])).toEqual([[entry.body.id, 15]]);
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
});
