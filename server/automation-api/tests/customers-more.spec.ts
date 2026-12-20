import crypto from 'node:crypto';
import { test, expect } from '../src/fixtures';
import { istDate } from '../src/dates';

const today = istDate();
const credit = (admin: any, id: number, body: Record<string, unknown> = {}) =>
  admin.post(`/api/customers/${id}/entries`, { type: 'CREDIT_GIVEN', amount: 100, ...body });
const pay = (admin: any, id: number, body: Record<string, unknown> = {}) =>
  admin.post(`/api/customers/${id}/entries`, { type: 'PAYMENT', amount: 10, payment_mode: 'CASH', ...body });
/** A date far in the past that no real user works on, so a day's totals contain only what the test wrote. */
const isolatedDay = () => istDate(-(3650 + crypto.randomInt(0, 30000)));
const rowFor = (body: any, id: number) => (body.rows as any[]).find((r) => r.customer_id === id);

test.describe('Customer list: counts and activity filters', () => {
  test('pending_count ignores the search and status filters', async ({ admin, make }) => {
    const owes = await make.customer();
    expect((await credit(admin, owes.id)).status).toBe(201);
    const all = (await admin.get('/api/customers?limit=1')).body.pending_count;
    const filtered = (await admin.get(`/api/customers?limit=1&search=${encodeURIComponent(owes.name)}&status=cleared`)).body.pending_count;
    expect(all).toBeGreaterThanOrEqual(1);
    expect(filtered).toBe(all);
  });

  test('activity combines with status and search', async ({ admin, make }) => {
    const cleared = await make.customer();
    const partly = await make.customer();
    await credit(admin, cleared.id, { amount: 50, entry_date: today });
    await pay(admin, cleared.id, { amount: 50, entry_date: today });
    await credit(admin, partly.id, { amount: 50, entry_date: today });
    await pay(admin, partly.id, { amount: 20, entry_date: today });

    const ids = async (qs: string) => ((await admin.get(`/api/customers?limit=100&activity=recovery_today&${qs}`)).body.customers as any[]).map((c) => c.id);
    const both = await ids('status=cleared');
    expect(both).toContain(cleared.id);
    expect(both).not.toContain(partly.id);
    expect(await ids(`search=${encodeURIComponent(partly.name)}`)).toEqual([partly.id]);
  });
});

test.describe('Customer ledger: paging and filters', () => {
  test('an empty ledger is one empty page; a page past the end is clamped to the last page', async ({ admin, make }) => {
    const customer = await make.customer();
    const empty = await admin.get(`/api/customers/${customer.id}/ledger?page=4`);
    expect(empty.status).toBe(200);
    expect(empty.body.entries).toEqual([]);
    expect(empty.body.pagination).toEqual({ total: 0, page: 1, limit: 25, totalPages: 1 });
    await credit(admin, customer.id, { amount: 10 });
    await credit(admin, customer.id, { amount: 20 });
    const clamped = await admin.get(`/api/customers/${customer.id}/ledger?page=50&limit=1`);
    expect(clamped.body.pagination).toMatchObject({ page: 2, totalPages: 2, total: 2 });
  });

  test('a filter that matches nothing returns no rows but still the totals and the dropdown options', async ({ admin, make }) => {
    const customer = await make.customer();
    await credit(admin, customer.id, { amount: 10, note: 'Curd' });
    await pay(admin, customer.id, { amount: 5 });
    const res = await admin.get(`/api/customers/${customer.id}/ledger?q=zzz-no-such-note`);
    expect(res.body.entries).toEqual([]);
    expect(res.body.pagination).toEqual({ total: 0, page: 1, limit: 25, totalPages: 1 });
    expect(res.body.entries_total).toBe(2);
    expect(res.body.balance).toBe(5);
    expect((res.body.filter_options.users as any[]).length).toBeGreaterThanOrEqual(1);
  });

  test('filters combine, the matches are paged and the page is clamped', async ({ admin, make }) => {
    const customer = await make.customer();
    await credit(admin, customer.id, { amount: 10, note: 'Curd' });
    await credit(admin, customer.id, { amount: 20, note: 'Milk' });
    await pay(admin, customer.id, { amount: 5 });
    const credits = await admin.get(`/api/customers/${customer.id}/ledger?type=CREDIT_GIVEN&limit=1&page=2`);
    expect(credits.body.pagination).toEqual({ total: 2, page: 2, limit: 1, totalPages: 2 });
    expect((credits.body.entries as any[]).map((e) => e.note)).toEqual(['Curd']); // newest first: Milk, then Curd
    const clamped = await admin.get(`/api/customers/${customer.id}/ledger?type=CREDIT_GIVEN&limit=1&page=9`);
    expect(clamped.body.pagination.page).toBe(2);
    expect(clamped.body.balance).toBe(25);
  });
});

test.describe('Customer daily summary: edge cases', () => {
  test('an empty day has no rows and zero totals', async ({ admin }) => {
    const res = await admin.get(`/api/customers/daily-summary?date=${isolatedDay()}`);
    expect(res.status).toBe(200);
    expect(res.body.rows).toEqual([]);
    expect(res.body.totals).toEqual({ credit_given: 0, recovered: 0, balance_owed: 0, advance_held: 0 });
  });

  test('money adds up exactly: 0.1 + 0.2 is 0.3', async ({ admin, make }) => {
    const customer = await make.customer();
    const day = isolatedDay();
    await credit(admin, customer.id, { amount: 0.1, entry_date: day });
    await credit(admin, customer.id, { amount: 0.2, entry_date: day });
    const res = await admin.get(`/api/customers/daily-summary?date=${day}&limit=100`);
    expect(rowFor(res.body, customer.id)).toMatchObject({ credit_given: 0.3, balance_owed: 0.3 });
    expect(res.body.totals.credit_given).toBe(0.3);
  });

  test('a view pages only its own rows, and a page past the end is clamped', async ({ admin, make }) => {
    const a = await make.customer();
    const b = await make.customer();
    const day = isolatedDay();
    for (const c of [a, b]) {
      await credit(admin, c.id, { amount: 50, entry_date: day });
      await pay(admin, c.id, { amount: 10, entry_date: day });
    }
    const first = await admin.get(`/api/customers/daily-summary?date=${day}&view=recovery&limit=1`);
    expect(first.body.rows).toHaveLength(1);
    expect(first.body.pagination).toEqual({ total: 2, page: 1, limit: 1, totalPages: 2 });
    expect(first.body.totals.credit_given).toBe(100); // the cards cover the whole day whichever view is open
    const past = await admin.get(`/api/customers/daily-summary?date=${day}&limit=1&page=9`);
    expect(past.body.pagination.page).toBe(2);
    expect(past.body.rows).toHaveLength(1);
    expect((await admin.get(`/api/customers/daily-summary?date=${day}`)).body.pagination).toEqual({ total: 2, page: 1, limit: 25, totalPages: 1 });
  });

  test('a customer deleted afterwards is still listed for the day it had activity', async ({ admin, make }) => {
    const customer = await make.customer();
    const day = isolatedDay();
    await credit(admin, customer.id, { amount: 40, entry_date: day });
    await pay(admin, customer.id, { amount: 40, entry_date: day });
    expect((await admin.del(`/api/customers/${customer.id}`)).status).toBe(200); // settled, so it can be deleted
    const res = await admin.get(`/api/customers/daily-summary?date=${day}&limit=100`);
    expect(rowFor(res.body, customer.id)).toMatchObject({ credit_given: 40, recovered: 40, balance_owed: 0 });
  });
});

test.describe('Entry dates and customer order', () => {
  test('an impossible calendar date on an entry is a 400', async ({ admin, make }) => {
    const customer = await make.customer();
    expect((await credit(admin, customer.id, { entry_date: '2026-02-30' })).status).toBe(400);
  });

  test('a new customer joins the end of the list', async ({ admin, make }) => {
    const first = await make.customer();
    const second = await make.customer();
    const pages = (await admin.get('/api/customers?limit=100')).body.pagination.totalPages;
    const last = (await admin.get(`/api/customers?limit=100&page=${pages}`)).body.customers as any[];
    const order = last.map((c) => c.id);
    expect(order).toContain(second.id); // the newest customer is on the last page
    expect(order.indexOf(second.id)).toBeGreaterThan(order.indexOf(first.id));
  });

  test('reordering is audited with the number of customers moved', async ({ admin, superAdmin, make }) => {
    const a = await make.customer();
    const b = await make.customer();
    const res = await admin.patch('/api/customers/reorder', { customerIds: [b.id, a.id] });
    expect(res.status).toBe(200);
    const logs = (await superAdmin.get('/api/audit-logs?action=CUSTOMER_REORDERED&limit=20')).body.data as any[];
    expect(logs.length).toBeGreaterThan(0);
    const values = typeof logs[0].new_values === 'string' ? JSON.parse(logs[0].new_values) : logs[0].new_values;
    expect(values.affected_count).toBeGreaterThanOrEqual(1);
  });

  test('the whole list can be sent at once: 2000 ids pass validation, 2001 is refused', async ({ admin }) => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => 900_000_000 + i);
    expect((await admin.patch('/api/customers/reorder', { customerIds: ids(2000) })).status).toBe(404); // valid shape, unknown customers
    expect((await admin.patch('/api/customers/reorder', { customerIds: ids(2001) })).status).toBe(400);
  });
});

test.describe('Products and quantities on a credit', () => {
  test('a quantity per product is stored in the product\'s own unit and shown with it; it is optional', async ({ admin, make }) => {
    const customer = await make.customer();
    const milk = await make.product({ unit: 'Packets' });
    const curd = await make.product({ unit: 'Liters' });
    const res = await credit(admin, customer.id, { amount: 250, products: [{ product_id: milk.id, quantity: 4 }, { product_id: curd.id, quantity: 1.5 }] });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const byId = Object.fromEntries((res.body.products as any[]).map((p) => [p.id, p]));
    expect(byId[milk.id]).toMatchObject({ unit: 'Packets', quantity: 4 });
    expect(byId[curd.id]).toMatchObject({ unit: 'Liters', quantity: 1.5 });
    const ledger = await admin.get(`/api/customers/${customer.id}/ledger`);
    expect((ledger.body.entries[0].products as any[]).map((p) => p.quantity).sort()).toEqual([1.5, 4]);

    const plain = await credit(admin, customer.id, { amount: 10, products: [{ product_id: milk.id }, { product_id: curd.id, quantity: null }] });
    expect((plain.body.products as any[]).map((p) => p.quantity)).toEqual([null, null]);
  });

  test('the older product_ids form means no quantity, repeats collapse, and an empty list is plain money', async ({ admin, make }) => {
    const customer = await make.customer();
    const milk = await make.product();
    const older = await credit(admin, customer.id, { amount: 10, product_ids: [milk.id] });
    expect(older.body.products[0].quantity).toBeNull();
    const repeated = await credit(admin, customer.id, { amount: 11, product_ids: [milk.id, milk.id, milk.id] });
    expect(repeated.status).toBe(201);
    expect(repeated.body.products).toHaveLength(1);
    const none = await credit(admin, customer.id, { amount: 12, product_ids: [] });
    expect(none.status).toBe(201);
    expect(none.body.products).toEqual([]);
    expect((await credit(admin, customer.id, { amount: 13 })).status).toBe(201);
  });

  test('a payment cannot carry products, on create or on edit', async ({ admin, make }) => {
    const customer = await make.customer();
    const milk = await make.product();
    await credit(admin, customer.id, { amount: 100 });
    expect((await pay(admin, customer.id, { product_ids: [milk.id] })).status).toBe(400);
    const payment = await pay(admin, customer.id, { amount: 20 });
    const edit = await admin.put(`/api/customers/${customer.id}/entries/${payment.body.id}`, { products: [{ product_id: milk.id, quantity: 1 }] });
    expect(edit.status).toBe(400);
    expect(edit.body.message).toMatch(/products apply to credits/i);
  });

  test('editing a credit replaces its quantities; editing only the note keeps them; products and product_ids cannot be mixed', async ({ admin, make }) => {
    const customer = await make.customer();
    const milk = await make.product({ unit: 'Packets' });
    const created = await credit(admin, customer.id, { amount: 100, products: [{ product_id: milk.id }] });
    const url = `/api/customers/${customer.id}/entries/${created.body.id}`;
    const edited = await admin.put(url, { products: [{ product_id: milk.id, quantity: 6 }] });
    expect(edited.status, JSON.stringify(edited.body)).toBe(200);
    expect(edited.body.products).toEqual([{ id: milk.id, name: milk.name, unit: 'Packets', quantity: 6 }]);
    const note = await admin.put(url, { note: 'only the note' });
    expect((note.body.products as any[]).map((p) => p.quantity)).toEqual([6]);
    expect((await admin.put(url, { products: [], product_ids: [] })).status).toBe(400);
  });

  test('allow_excess on a credit edit is refused, and on its own it is not an edit', async ({ admin, make }) => {
    const customer = await make.customer();
    const created = await credit(admin, customer.id, { amount: 100 });
    const payment = await pay(admin, customer.id, { amount: 10 });
    const asCredit = await admin.put(`/api/customers/${customer.id}/entries/${created.body.id}`, { amount: 900, allow_excess: true });
    expect(asCredit.status).toBe(400);
    expect(asCredit.body.message).toMatch(/payments only/i);
    const alone = await admin.put(`/api/customers/${customer.id}/entries/${payment.body.id}`, { allow_excess: true });
    expect(alone.status).toBe(400);
    expect(alone.body.message).toMatch(/nothing to update/i);
  });
});
