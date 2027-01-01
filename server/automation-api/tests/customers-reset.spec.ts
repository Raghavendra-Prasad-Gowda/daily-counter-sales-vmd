import { test, expect } from '../src/fixtures';
import { istDate } from '../src/dates';

// Resetting deletes ledger history for good. A live test therefore only ever resets a customer it created:
// never send a valid `{ all: true }` here. The all-customers path is covered by server/tests/playwright.
test.describe('Customers: super admin balance reset', () => {
  test('clears one customer\'s whole history and leaves other customers alone', async ({ admin, superAdmin, make }) => {
    const target = await make.customer();
    const bystander = await make.customer();
    const add = (id: number, body: Record<string, unknown>) => admin.post(`/api/customers/${id}/entries`, body);
    await add(target.id, { type: 'CREDIT_GIVEN', amount: 100 });
    await add(target.id, { type: 'PAYMENT', amount: 150, payment_mode: 'CASH', allow_excess: true });
    await add(bystander.id, { type: 'CREDIT_GIVEN', amount: 70 });

    const res = await superAdmin.post('/api/customers/reset', { customer_id: target.id, confirm: 'RESET' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ customers_reset: 1, entries_deleted: 2 });
    const ledger = (await admin.get(`/api/customers/${target.id}/ledger`)).body;
    expect(ledger.balance).toBe(0);
    expect(ledger.entries).toHaveLength(0);
    expect((await admin.get(`/api/customers/${bystander.id}/ledger`)).body.balance).toBe(70);

    // Nothing left to delete is not an error.
    const again = await superAdmin.post('/api/customers/reset', { customer_id: target.id, confirm: 'RESET' });
    expect(again.body).toEqual({ customers_reset: 0, entries_deleted: 0 });
  });

  test('an ordinary admin and a salesperson are refused', async ({ admin, sales, make, run }) => {
    test.skip(run.adminIsSuper, 'the configured admin is a super admin, so it is allowed through');
    const customer = await make.customer();
    await admin.post(`/api/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 25 });
    for (const api of [admin, sales]) {
      expect((await api.post('/api/customers/reset', { customer_id: customer.id, confirm: 'RESET' })).status).toBe(403);
    }
    expect((await admin.get(`/api/customers/${customer.id}/ledger`)).body.balance).toBe(25);
  });

  test('a missing confirmation or an unclear target is refused', async ({ superAdmin, make }) => {
    const customer = await make.customer();
    const bad = [
      { customer_id: customer.id },
      { customer_id: customer.id, confirm: 'reset' },
      { confirm: 'RESET' },
      { customer_id: customer.id, all: true, confirm: 'nope' },
      { all: false, confirm: 'RESET' },
    ];
    for (const body of bad) expect((await superAdmin.post('/api/customers/reset', body)).status).toBe(400);
    expect((await superAdmin.post('/api/customers/reset', { customer_id: 99999999, confirm: 'RESET' })).status).toBe(404);
  });
});

test.describe('Auto-lock: past days are closed to salespersons', () => {
  test('a date nobody unlocked refuses a salesperson until an admin unlocks it', async ({ admin, sales, make }) => {
    const customer = await make.customer();
    const date = istDate(-(3650 + Math.floor(Math.random() * 30000)));
    const credit = () => sales.post(`/api/sales-credit/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 20, entry_date: date });
    test.skip(Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hour12: false }).format(new Date())) < 1, 'before 1 AM India nothing is auto-locked');
    expect((await credit()).status).toBe(403);
    expect((await admin.del(`/api/inventory/lock/${date}`)).status).toBe(200);
    // The auto-lock closed the shifts too; release this salesperson's credit.
    const shifts = (await admin.get(`/api/inventory/lock/shift-lock/${date}`)).body as { shift_id: number }[];
    for (const s of shifts) expect((await admin.del(`/api/inventory/lock/shift-lock/${date}/${s.shift_id}`)).status).toBe(200);
    expect((await credit()).status).toBe(201);
  });
});
