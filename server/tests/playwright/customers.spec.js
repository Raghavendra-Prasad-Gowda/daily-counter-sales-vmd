'use strict';

/**
 * Customers API Tests
 * Suite: Customer credit ledger (/api/customers)
 *
 * Uses a small in-memory fake behind the Prisma mock so balance, overpayment,
 * reversal and delete rules are exercised end to end through the real controller.
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');

const { test, ctx, makeAdminToken, makeSalespersonToken } = setupSuite();

const TODAY = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const asAdmin = () => ({ Authorization: `Bearer ${makeAdminToken()}` });

let customers;
let entries;
let products;

const matchesWhere = (row, where = {}) =>
  Object.entries(where).every(([k, v]) => {
    if (k === 'NOT') return row.id !== v.id;
    if (v && typeof v === 'object' && 'equals' in v) return String(row[k]).toLowerCase() === v.equals.toLowerCase();
    if (v && typeof v === 'object' && 'contains' in v) return String(row[k]).toLowerCase().includes(v.contains.toLowerCase());
    return row[k] === v;
  });

test.beforeEach(() => {
  customers = [];
  entries = [];
  products = [
    { id: 10, name: 'Milk 500ml', is_active: true },
    { id: 11, name: 'Old Curd', is_active: false },
    { id: 12, name: 'Curd 1kg', is_active: true },
  ];
  const m = ctx.mockPrisma;

  m.product.findMany.mockImplementation(async ({ where }) =>
    products.filter((p) => where.id.in.includes(p.id) && p.is_active === where.is_active).map((p) => ({ id: p.id })));

  m.$queryRaw.mockResolvedValue([]);
  m.$transaction.mockImplementation(async (cb) => cb(m));
  m.auditLog.create.mockResolvedValue({});

  m.customer.findMany.mockImplementation(async ({ where } = {}) => customers.filter((c) => matchesWhere(c, where)));
  m.customer.findUnique.mockImplementation(async ({ where }) => customers.find((c) => c.id === where.id) || null);
  m.customer.findFirst.mockImplementation(async ({ where }) => customers.find((c) => matchesWhere(c, where)) || null);
  m.customer.create.mockImplementation(async ({ data }) => {
    const c = { id: customers.length + 1, is_active: true, created_at: new Date(), updated_at: new Date(), mobile: null, ...data };
    customers.push(c);
    return c;
  });
  m.customer.update.mockImplementation(async ({ where, data }) => {
    const c = customers.find((x) => x.id === where.id);
    Object.assign(c, data);
    return c;
  });

  m.customerLedgerEntry.groupBy.mockImplementation(async () => {
    const byCustomer = {};
    entries.forEach((e) => { byCustomer[e.customer_id] = (byCustomer[e.customer_id] || 0) + Number(e.signed_amount); });
    return Object.entries(byCustomer).map(([cid, sum]) => ({ customer_id: Number(cid), _sum: { signed_amount: sum } }));
  });
  m.customerLedgerEntry.findMany.mockImplementation(async ({ where } = {}) => entries.filter((e) => matchesWhere(e, where)));
  m.customerLedgerEntry.findUnique.mockImplementation(async ({ where }) => entries.find((e) => e.id === where.id) || null);
  m.customerLedgerEntry.findFirst.mockImplementation(async ({ where }) => entries.find((e) => matchesWhere(e, where)) || null);
  m.customerLedgerEntry.create.mockImplementation(async ({ data }) => {
    const e = {
      id: entries.length + 1, created_at: new Date(), payment_mode: null, note: null, reverses_entry_id: null, ...data,
      products: (data.products?.create || []).map(({ product_id }) => ({ product_id, product: { name: products.find((p) => p.id === product_id).name } })),
      creator: { username: 'admin' },
    };
    entries.push(e);
    return e;
  });
});

const createCustomer = (request, body) =>
  request.post('/api/customers', { headers: asAdmin(), data: body });

const addEntry = (request, id, body) =>
  request.post(`/api/customers/${id}/entries`, { headers: asAdmin(), data: body });

// ─── Access control ───────────────────────────────────────────────────────────

test.describe('access control', () => {
  test('returns 403 without a token', async ({ request }) => {
    expect((await request.get('/api/customers')).status()).toBe(403);
  });

  test('returns 403 for a salesperson on every endpoint', async ({ request }) => {
    const headers = { Authorization: `Bearer ${makeSalespersonToken()}` };
    expect((await request.get('/api/customers', { headers })).status()).toBe(403);
    expect((await request.post('/api/customers', { headers, data: { name: 'A' } })).status()).toBe(403);
    expect((await request.delete('/api/customers/1', { headers })).status()).toBe(403);
    expect((await request.get('/api/customers/1/ledger', { headers })).status()).toBe(403);
    expect((await request.post('/api/customers/1/entries', { headers, data: {} })).status()).toBe(403);
  });
});

// ─── Create / list ────────────────────────────────────────────────────────────

test.describe('POST /api/customers', () => {
  test('creates a customer with an opening balance', async ({ request }) => {
    const res = await createCustomer(request, { name: 'Ramesh', mobile: '9999999999', opening_balance: 500 });
    expect(res.status()).toBe(201);
    expect((await res.json()).balance).toBe(500);
    expect(entries).toHaveLength(1);
    expect(entries[0].type).toBe('OPENING');
  });

  test('creates a customer without an opening balance', async ({ request }) => {
    const res = await createCustomer(request, { name: 'Suresh' });
    expect(res.status()).toBe(201);
    expect(entries).toHaveLength(0);
  });

  test('returns 400 for a missing name', async ({ request }) => {
    expect((await createCustomer(request, { name: '  ' })).status()).toBe(400);
  });

  test('returns 400 for a negative or 3-decimal opening balance', async ({ request }) => {
    expect((await createCustomer(request, { name: 'A', opening_balance: -5 })).status()).toBe(400);
    expect((await createCustomer(request, { name: 'B', opening_balance: 1.234 })).status()).toBe(400);
  });

  test('returns 400 for a duplicate active name (case-insensitive)', async ({ request }) => {
    await createCustomer(request, { name: 'Ramesh' });
    const res = await createCustomer(request, { name: 'ramesh' });
    expect(res.status()).toBe(400);
  });
});

test.describe('POST /api/customers with products', () => {
  test('stores the products on the opening balance entry', async ({ request }) => {
    const res = await createCustomer(request, { name: 'P', opening_balance: 500, product_ids: [10, 12] });
    expect(res.status()).toBe(201);
    const ledger = await (await request.get('/api/customers/1/ledger', { headers: asAdmin() })).json();
    expect(ledger.entries[0].type).toBe('OPENING');
    expect(ledger.entries[0].products.map((p) => p.name)).toEqual(['Milk 500ml', 'Curd 1kg']);
  });

  test('products need an opening balance', async ({ request }) => {
    const res = await createCustomer(request, { name: 'P', product_ids: [10] });
    expect(res.status()).toBe(400);
    expect(customers).toHaveLength(0);
  });

  test('an empty product list without a balance is fine', async ({ request }) => {
    expect((await createCustomer(request, { name: 'P', product_ids: [] })).status()).toBe(201);
  });

  test('rejects inactive products and creates nothing', async ({ request }) => {
    const res = await createCustomer(request, { name: 'P', opening_balance: 10, product_ids: [11] });
    expect(res.status()).toBe(400);
    expect(entries).toHaveLength(0);
  });
});

test.describe('GET /api/customers', () => {
  test('lists customers with balances and total outstanding', async ({ request }) => {
    await createCustomer(request, { name: 'A', opening_balance: 300 });
    await createCustomer(request, { name: 'B', opening_balance: 200.5 });

    const res = await request.get('/api/customers', { headers: asAdmin() });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.customers.map((c) => c.balance).sort()).toEqual([200.5, 300]);
    expect(body.total_outstanding).toBe(500.5);
  });
});

// ─── Entries ──────────────────────────────────────────────────────────────────

test.describe('POST /api/customers/:id/entries', () => {
  test('credit then partial payment reduces the balance', async ({ request }) => {
    await createCustomer(request, { name: 'A' });
    expect((await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 1000 })).status()).toBe(201);
    expect((await addEntry(request, 1, { type: 'PAYMENT', amount: 400, payment_mode: 'UPI' })).status()).toBe(201);

    const ledger = await (await request.get('/api/customers/1/ledger', { headers: asAdmin() })).json();
    expect(ledger.balance).toBe(600);
    expect(ledger.entries.map((e) => e.running_balance)).toEqual([1000, 600]);
  });

  test('records several products on a credit and returns them in the ledger', async ({ request }) => {
    await createCustomer(request, { name: 'A' });
    const res = await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 250, product_ids: [10, 12], note: 'Two crates\nfor the wedding' });
    expect(res.status()).toBe(201);
    expect(await res.json()).toMatchObject({
      products: [{ id: 10, name: 'Milk 500ml' }, { id: 12, name: 'Curd 1kg' }],
      created_by_name: 'admin',
    });

    const ledger = await (await request.get('/api/customers/1/ledger', { headers: asAdmin() })).json();
    expect(ledger.entries[0]).toMatchObject({ created_by_name: 'admin', note: 'Two crates\nfor the wedding' });
    expect(ledger.entries[0].products.map((p) => p.name)).toEqual(['Milk 500ml', 'Curd 1kg']);
  });

  test('collapses duplicate product ids', async ({ request }) => {
    await createCustomer(request, { name: 'A' });
    const res = await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 10, product_ids: [10, 10, 10] });
    expect(res.status()).toBe(201);
    expect((await res.json()).products).toHaveLength(1);
  });

  test('a credit without products (plain money) is still accepted', async ({ request }) => {
    await createCustomer(request, { name: 'A' });
    expect((await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 100 })).status()).toBe(201);
    const res = await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 50, product_ids: [] });
    expect(res.status()).toBe(201);
    expect((await res.json()).products).toEqual([]);
  });

  test('rejects the whole entry if any product is inactive or unknown', async ({ request }) => {
    await createCustomer(request, { name: 'A' });
    for (const product_ids of [[11], [999], [10, 11]]) {
      const res = await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 10, product_ids });
      expect(res.status()).toBe(400);
      expect((await res.json()).message).toMatch(/products are not available/i);
    }
    expect(entries).toHaveLength(0);
  });

  test('a payment cannot carry products', async ({ request }) => {
    await createCustomer(request, { name: 'A', opening_balance: 100 });
    const res = await addEntry(request, 1, { type: 'PAYMENT', amount: 10, payment_mode: 'CASH', product_ids: [10] });
    expect(res.status()).toBe(400);
  });

  test('accepts a note up to 2000 characters and rejects longer', async ({ request }) => {
    await createCustomer(request, { name: 'A' });
    expect((await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 10, note: 'x'.repeat(2000) })).status()).toBe(201);
    expect((await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 10, note: 'x'.repeat(2001) })).status()).toBe(400);
  });

  test('blocks a payment larger than the balance', async ({ request }) => {
    await createCustomer(request, { name: 'A', opening_balance: 100 });
    const res = await addEntry(request, 1, { type: 'PAYMENT', amount: 100.01, payment_mode: 'CASH' });
    expect(res.status()).toBe(400);
    expect((await res.json()).message).toMatch(/exceeds/i);
  });

  test('blocks a backdated payment that would make the balance negative at that date', async ({ request }) => {
    await createCustomer(request, { name: 'A' });
    await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 100 });
    const res = await addEntry(request, 1, { type: 'PAYMENT', amount: 50, payment_mode: 'CASH', entry_date: '2000-01-01' });
    expect(res.status()).toBe(400);
  });

  test('rejects non-calendar entry dates like 2026-02-30', async ({ request }) => {
    await createCustomer(request, { name: 'A', opening_balance: 100 });
    expect((await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 10, entry_date: '2026-02-30' })).status()).toBe(400);
  });

  test('accepts a backdated credit and orders the ledger by entry date', async ({ request }) => {
    await createCustomer(request, { name: 'A' });
    await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 100, entry_date: TODAY });
    await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 50, entry_date: '2025-01-01' });
    const ledger = await (await request.get('/api/customers/1/ledger', { headers: asAdmin() })).json();
    expect(ledger.entries.map((e) => [e.entry_date, e.running_balance])).toEqual([['2025-01-01', 50], [TODAY, 150]]);
  });

  test('requires a payment mode for payments and rejects it for credit', async ({ request }) => {
    await createCustomer(request, { name: 'A', opening_balance: 100 });
    expect((await addEntry(request, 1, { type: 'PAYMENT', amount: 10 })).status()).toBe(400);
    expect((await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 10, payment_mode: 'CASH' })).status()).toBe(400);
  });

  test('rejects a future entry date, zero amount and unknown type', async ({ request }) => {
    await createCustomer(request, { name: 'A', opening_balance: 100 });
    expect((await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 10, entry_date: '2999-01-01' })).status()).toBe(400);
    expect((await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 0 })).status()).toBe(400);
    expect((await addEntry(request, 1, { type: 'REVERSAL', amount: 10 })).status()).toBe(400);
  });

  test('returns 404 for an unknown customer and 400 for a bad id', async ({ request }) => {
    expect((await addEntry(request, 99, { type: 'CREDIT_GIVEN', amount: 10 })).status()).toBe(404);
    expect((await addEntry(request, 'abc', { type: 'CREDIT_GIVEN', amount: 10 })).status()).toBe(400);
  });

  test('rejects entries for a deleted customer', async ({ request }) => {
    await createCustomer(request, { name: 'A' });
    await request.delete('/api/customers/1', { headers: asAdmin() });
    expect((await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 10 })).status()).toBe(400);
  });
});

// ─── Reversal ─────────────────────────────────────────────────────────────────

test.describe('POST /api/customers/:id/entries/:entryId/reverse', () => {
  test('reversing a payment restores the balance, and only once', async ({ request }) => {
    await createCustomer(request, { name: 'A', opening_balance: 500 });
    await addEntry(request, 1, { type: 'PAYMENT', amount: 200, payment_mode: 'CASH' });

    const res = await request.post('/api/customers/1/entries/2/reverse', { headers: asAdmin(), data: {} });
    expect(res.status()).toBe(201);

    const ledger = await (await request.get('/api/customers/1/ledger', { headers: asAdmin() })).json();
    expect(ledger.balance).toBe(500);
    expect(ledger.entries.find((e) => e.id === 2).is_reversed).toBe(true);

    const again = await request.post('/api/customers/1/entries/2/reverse', { headers: asAdmin(), data: {} });
    expect(again.status()).toBe(400);
  });

  test('blocks reversing a credit that has already been paid off', async ({ request }) => {
    await createCustomer(request, { name: 'A', opening_balance: 500 });
    await addEntry(request, 1, { type: 'PAYMENT', amount: 500, payment_mode: 'CASH' });
    const res = await request.post('/api/customers/1/entries/1/reverse', { headers: asAdmin(), data: {} });
    expect(res.status()).toBe(400);
  });

  test('cannot reverse a reversal; unknown entry returns 404', async ({ request }) => {
    await createCustomer(request, { name: 'A', opening_balance: 500 });
    await addEntry(request, 1, { type: 'PAYMENT', amount: 100, payment_mode: 'CASH' });
    await request.post('/api/customers/1/entries/2/reverse', { headers: asAdmin(), data: {} });
    expect((await request.post('/api/customers/1/entries/3/reverse', { headers: asAdmin(), data: {} })).status()).toBe(400);
    expect((await request.post('/api/customers/1/entries/99/reverse', { headers: asAdmin(), data: {} })).status()).toBe(404);
  });
});

// ─── Delete / restore ─────────────────────────────────────────────────────────

test.describe('DELETE and restore', () => {
  test('refuses to delete a customer with a non-zero balance', async ({ request }) => {
    await createCustomer(request, { name: 'A', opening_balance: 50 });
    const res = await request.delete('/api/customers/1', { headers: asAdmin() });
    expect(res.status()).toBe(400);
    expect((await res.json()).message).toMatch(/still owes/i);
    expect(customers[0].is_active).toBe(true);
  });

  test('soft-deletes a settled customer and keeps history; restore brings it back', async ({ request }) => {
    await createCustomer(request, { name: 'A', opening_balance: 50 });
    await addEntry(request, 1, { type: 'PAYMENT', amount: 50, payment_mode: 'CASH' });

    expect((await request.delete('/api/customers/1', { headers: asAdmin() })).status()).toBe(200);
    expect(customers[0].is_active).toBe(false);
    expect(entries).toHaveLength(2);

    const hidden = await (await request.get('/api/customers', { headers: asAdmin() })).json();
    expect(hidden.customers).toHaveLength(0);

    expect((await request.patch('/api/customers/1/restore', { headers: asAdmin() })).status()).toBe(200);
    expect(customers[0].is_active).toBe(true);
  });

  test('restore is refused when an active customer has taken the name', async ({ request }) => {
    await createCustomer(request, { name: 'A' });
    await request.delete('/api/customers/1', { headers: asAdmin() });
    await createCustomer(request, { name: 'A' });
    expect((await request.patch('/api/customers/1/restore', { headers: asAdmin() })).status()).toBe(400);
  });
});

// ─── Update ───────────────────────────────────────────────────────────────────

test.describe('PUT /api/customers/:id', () => {
  test('updates the mobile number', async ({ request }) => {
    await createCustomer(request, { name: 'A' });
    const res = await request.put('/api/customers/1', { headers: asAdmin(), data: { mobile: '8888888888' } });
    expect(res.status()).toBe(200);
    expect((await res.json()).mobile).toBe('8888888888');
  });

  test('returns 404 for an unknown customer', async ({ request }) => {
    expect((await request.put('/api/customers/9', { headers: asAdmin(), data: { mobile: null } })).status()).toBe(404);
  });
});
