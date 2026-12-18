import { test, expect } from '../src/fixtures';
import { istDate } from '../src/dates';

const today = istDate();

test.describe('Customers', () => {
  test('an admin adds a customer who starts with a zero balance', async ({ admin, make }) => {
    const customer = await make.customer();
    expect(customer.balance).toBe(0);
    expect(customer.is_active).toBe(true);
    const list = await admin.get(`/api/customers?search=${encodeURIComponent(customer.name)}`);
    expect(list.status).toBe(200);
    expect((list.body.customers as any[]).some((c) => c.id === customer.id)).toBe(true);
  });

  test('name and mobile are both mandatory', async ({ admin, make }) => {
    const noMobile = await admin.post('/api/customers', { name: make.name('cust') });
    expect(noMobile.status).toBe(400);
    expect(noMobile.body.message).toBe('Mobile number is required');
    expect((await admin.post('/api/customers', { mobile: '9876543210' })).status).toBe(400);
  });

  test('a mobile number must be 10 to 15 digits', async ({ admin, make }) => {
    const res = await admin.post('/api/customers', { name: make.name('cust'), mobile: '12345' });
    expect(res.status).toBe(400);
  });

  test('removed fields are rejected instead of silently ignored', async ({ admin, make }) => {
    const res = await admin.post('/api/customers', { name: make.name('cust'), mobile: '9876543210', opening_balance: 500 });
    expect(res.status).toBe(400);
  });

  test('an active customer name cannot be used twice', async ({ admin, make }) => {
    const customer = await make.customer();
    const res = await admin.post('/api/customers', { name: customer.name, mobile: '9876543211' });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('An active customer with this name already exists');
  });

  test('an admin changes the mobile number only', async ({ admin, make }) => {
    const customer = await make.customer();
    const res = await admin.put(`/api/customers/${customer.id}`, { mobile: '9123456789' });
    expect(res.status).toBe(200);
    expect(res.body.mobile).toBe('9123456789');
    expect(res.body.name).toBe(customer.name);
  });
});

test.describe('Customer credit ledger (admin)', () => {
  test('credit raises the balance and a payment lowers it', async ({ admin, make }) => {
    const customer = await make.customer();
    const credit = await admin.post(`/api/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 100 });
    expect(credit.status).toBe(201);
    expect(credit.body.signed_amount).toBe(100);
    const pay = await admin.post(`/api/customers/${customer.id}/entries`, { type: 'PAYMENT', amount: 40, payment_mode: 'CASH' });
    expect(pay.status).toBe(201);
    expect(pay.body.signed_amount).toBe(-40);

    const ledger = await admin.get(`/api/customers/${customer.id}/ledger`);
    expect(ledger.status).toBe(200);
    expect(ledger.body.balance).toBe(60);
    // Newest first, each with the running balance after it.
    const entries = ledger.body.entries as any[];
    expect(entries.map((e) => e.type)).toEqual(['PAYMENT', 'CREDIT_GIVEN']);
    expect(entries.map((e) => e.running_balance)).toEqual([60, 100]);
  });

  test('a payment must say how it was paid', async ({ admin, make }) => {
    const customer = await make.customer();
    const res = await admin.post(`/api/customers/${customer.id}/entries`, { type: 'PAYMENT', amount: 5 });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Payment mode is required for a payment');
  });

  test('an entry cannot be dated in the future', async ({ admin, make }) => {
    const customer = await make.customer();
    const res = await admin.post(`/api/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 5, entry_date: istDate(5) });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Entry date cannot be in the future');
  });

  test('an amount must be positive', async ({ admin, make }) => {
    const customer = await make.customer();
    for (const amount of [0, -10]) {
      const res = await admin.post(`/api/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount });
      expect(res.status, `amount ${amount}`).toBe(400);
    }
  });

  test('a customer who still owes money cannot be deleted', async ({ admin, make }) => {
    const customer = await make.customer();
    await admin.post(`/api/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 60 });
    const res = await admin.del(`/api/customers/${customer.id}`);
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/customer still owes/);
  });

  test('an overpayment is refused unless confirmed, then kept as an advance (negative balance)', async ({ admin, make }) => {
    const customer = await make.customer();
    await admin.post(`/api/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 50 });

    const refused = await admin.post(`/api/customers/${customer.id}/entries`, { type: 'PAYMENT', amount: 80, payment_mode: 'UPI' });
    expect(refused.status).toBe(400);
    expect(refused.body.message).toBe('Payment exceeds the amount owed by this customer');
    expect((await admin.get(`/api/customers/${customer.id}/ledger`)).body.balance).toBe(50);

    const confirmed = await admin.post(`/api/customers/${customer.id}/entries`, { type: 'PAYMENT', amount: 80, payment_mode: 'UPI', allow_excess: true });
    expect(confirmed.status).toBe(201);
    expect((await admin.get(`/api/customers/${customer.id}/ledger`)).body.balance).toBe(-30);
  });

  test('editing an amount recalculates the balance; deleting entries settles it and allows deleting the customer', async ({ admin, make }) => {
    const customer = await make.customer();
    const credit = await admin.post(`/api/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 100 });
    const edit = await admin.put(`/api/customers/${customer.id}/entries/${credit.body.id}`, { amount: 150 });
    expect(edit.status).toBe(200);
    expect((await admin.get(`/api/customers/${customer.id}/ledger`)).body.balance).toBe(150);

    expect((await admin.del(`/api/customers/${customer.id}/entries/${credit.body.id}`)).status).toBe(200);
    expect((await admin.get(`/api/customers/${customer.id}/ledger`)).body.balance).toBe(0);
    expect((await admin.del(`/api/customers/${customer.id}`)).status).toBe(200);

    // A deleted customer can be restored.
    const restored = await admin.patch(`/api/customers/${customer.id}/restore`);
    expect(restored.status).toBe(200);
    expect(restored.body.is_active).toBe(true);
  });

  test('a credit can carry products', async ({ admin, make }) => {
    const customer = await make.customer();
    const product = await make.product();
    const res = await admin.post(`/api/customers/${customer.id}/entries`, {
      type: 'CREDIT_GIVEN',
      amount: 90,
      products: [{ product_id: product.id, quantity: 2 }],
    });
    expect(res.status).toBe(201);
    expect(res.body.products).toHaveLength(1);
    expect(res.body.products[0].id ?? res.body.products[0].product_id).toBe(product.id);
  });

  test('the statement covers a date range with its opening balance', async ({ admin, make }) => {
    const customer = await make.customer();
    await admin.post(`/api/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 70 });
    const res = await admin.get(`/api/customers/${customer.id}/statement?from=${today}&to=${today}`);
    expect(res.status).toBe(200);
    expect(res.body.opening_balance).toBe(0);
    expect((res.body.entries as any[]).length).toBeGreaterThanOrEqual(1);
  });

  test('statement and report refuse a reversed or future range', async ({ admin, make }) => {
    const customer = await make.customer();
    expect((await admin.get(`/api/customers/${customer.id}/statement?from=${today}&to=${istDate(-3)}`)).status).toBe(400);
    expect((await admin.get(`/api/customers/${customer.id}/statement?from=${today}&to=${istDate(3)}`)).status).toBe(400);
    expect((await admin.get(`/api/customers/report?from=${today}&to=${istDate(-3)}`)).status).toBe(400);
  });

  test("today's daily summary lists a customer with credit today", async ({ admin, make }) => {
    const customer = await make.customer();
    await admin.post(`/api/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 30 });
    const res = await admin.get(`/api/customers/daily-summary?date=${today}&view=credit&limit=100`);
    expect(res.status).toBe(200);
    expect((res.body.rows as any[]).some((r) => r.customer_id === customer.id)).toBe(true);
    const future = await admin.get(`/api/customers/daily-summary?date=${istDate(3)}`);
    expect(future.status).toBe(400);
  });

  test('the status filter finds customers who owe money', async ({ admin, make }) => {
    const customer = await make.customer();
    await admin.post(`/api/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 10 });
    const res = await admin.get(`/api/customers?status=pending&search=${encodeURIComponent(customer.name)}`);
    expect((res.body.customers as any[]).map((c) => c.id)).toContain(customer.id);
    const cleared = await admin.get(`/api/customers?status=cleared&search=${encodeURIComponent(customer.name)}`);
    expect((cleared.body.customers as any[]).map((c) => c.id)).not.toContain(customer.id);
  });

  test('an unknown customer is 404 and a malformed id is 400', async ({ admin }) => {
    expect((await admin.get('/api/customers/99999999/ledger')).status).toBe(404);
    expect((await admin.get('/api/customers/abc/ledger')).status).toBe(400);
  });
});
