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

const { test, ctx, makeAdminToken, makeSalespersonToken, makeToken } = setupSuite();

const TODAY = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const asAdmin = () => ({ Authorization: `Bearer ${makeAdminToken()}` });

let customers;
let entries;
let products;
let auditLogs;
const USERS = [{ id: 1, username: 'admin' }, { id: 5, username: 'priya' }];

const matchesWhere = (row, where = {}) =>
  Object.entries(where).every(([k, v]) => {
    if (k === 'NOT') return row.id !== v.id;
    if (k === 'OR') return v.some((w) => matchesWhere(row, w));
    if (k === 'customer') return matchesWhere(customers.find((c) => c.id === row.customer_id) || {}, v);
    if (v instanceof Date) return row[k] instanceof Date && row[k].getTime() === v.getTime();
    if (v && typeof v === 'object' && ('lte' in v || 'gte' in v)) {
      const t = new Date(row[k]).getTime();
      return (!('lte' in v) || t <= v.lte.getTime()) && (!('gte' in v) || t >= v.gte.getTime());
    }
    if (v && typeof v === 'object' && 'in' in v) return v.in.includes(row[k]);
    if (v && typeof v === 'object' && 'equals' in v) return String(row[k]).toLowerCase() === v.equals.toLowerCase();
    if (v && typeof v === 'object' && 'contains' in v) return String(row[k] ?? '').toLowerCase().includes(v.contains.toLowerCase());
    return row[k] === v;
  });

test.beforeEach(() => {
  customers = [];
  entries = [];
  products = [
    { id: 10, name: 'Milk 500ml', unit: 'Packets', is_active: true },
    { id: 11, name: 'Old Curd', is_active: false },
    { id: 12, name: 'Curd 1kg', unit: 'Liters', is_active: true },
  ];
  const m = ctx.mockPrisma;

  m.product.findMany.mockImplementation(async ({ where }) =>
    products.filter((p) => where.id.in.includes(p.id) && p.is_active === where.is_active).map((p) => ({ id: p.id })));

  m.$queryRaw.mockResolvedValue([]);
  m.$transaction.mockImplementation(async (cb) => cb(m));
  auditLogs = [];
  m.auditLog.create.mockImplementation(async ({ data }) => { auditLogs.push(data); return {}; });

  m.customer.count.mockImplementation(async ({ where } = {}) => customers.filter((c) => matchesWhere(c, where)).length);
  m.customer.findMany.mockImplementation(async ({ where, skip = 0, take } = {}) => {
    const rows = customers.filter((c) => matchesWhere(c, where)).sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0) || a.name.localeCompare(b.name));
    return take === undefined ? rows : rows.slice(skip, skip + take);
  });
  m.customer.aggregate.mockImplementation(async () => ({ _max: { display_order: customers.reduce((mx, c) => Math.max(mx, c.display_order ?? 0), 0) || null } }));
  m.customer.findUnique.mockImplementation(async ({ where }) => customers.find((c) => c.id === where.id) || null);
  m.customer.findFirst.mockImplementation(async ({ where }) => customers.find((c) => matchesWhere(c, where)) || null);
  m.customer.create.mockImplementation(async ({ data }) => {
    const c = {
      id: customers.length + 1, is_active: true, created_at: new Date(), updated_at: new Date(), mobile: null, created_by: null, ...data,
      creator: data.created_by ? { username: data.created_by === 1 ? 'admin' : 'priya' } : null,
    };
    customers.push(c);
    return c;
  });
  m.customer.update.mockImplementation(async ({ where, data }) => {
    const c = customers.find((x) => x.id === where.id);
    Object.assign(c, data);
    return c;
  });

  m.customerLedgerEntry.groupBy.mockImplementation(async ({ where, by } = {}) => {
    if (by?.[0] === 'created_by') return [...new Set(entries.filter((e) => matchesWhere(e, where)).map((e) => e.created_by))].map((created_by) => ({ created_by }));
    const byCustomer = {};
    entries.filter((e) => matchesWhere(e, where)).forEach((e) => { byCustomer[e.customer_id] = (byCustomer[e.customer_id] || 0) + Number(e.signed_amount); });
    return Object.entries(byCustomer).map(([cid, sum]) => ({ customer_id: Number(cid), _sum: { signed_amount: sum } }));
  });
  m.customerLedgerEntry.findMany.mockImplementation(async ({ where, include, orderBy } = {}) => {
    let rows = entries.filter((e) => matchesWhere(e, where));
    if (orderBy) rows = [...rows].sort((a, b) => new Date(a.entry_date) - new Date(b.entry_date) || a.id - b.id);
    return include?.customer ? rows.map((e) => ({ ...e, customer: customers.find((c) => c.id === e.customer_id) })) : rows;
  });
  m.user.findMany.mockImplementation(async ({ where } = {}) => USERS.filter((u) => !where?.id?.in || where.id.in.includes(u.id)));
  m.customerLedgerEntry.findUnique.mockImplementation(async ({ where }) => entries.find((e) => e.id === where.id) || null);
  m.customerLedgerEntry.findFirst.mockImplementation(async ({ where }) => entries.find((e) => matchesWhere(e, where)) || null);
  m.customerLedgerEntry.create.mockImplementation(async ({ data }) => {
    const e = {
      id: entries.length + 1, created_at: new Date(), payment_mode: null, note: null, reverses_entry_id: null, ...data,
      products: (data.products?.create || []).map(({ product_id, quantity = null }) => ({ product_id, quantity, product: { name: products.find((p) => p.id === product_id).name, unit: products.find((p) => p.id === product_id).unit ?? null } })),
      creator: { username: data.created_by === 1 ? 'admin' : 'priya' },
    };
    entries.push(e);
    return e;
  });
  m.customerLedgerEntry.update.mockImplementation(async ({ where, data: { products: nested, ...data } }) => {
    const e = entries.find((x) => x.id === where.id);
    Object.assign(e, data);
    if (nested) {
      e.products = (nested.create || []).map(({ product_id, quantity = null }) => ({ product_id, quantity, product: { name: products.find((p) => p.id === product_id).name, unit: products.find((p) => p.id === product_id).unit ?? null } }));
    }
    return e;
  });
  m.customerLedgerEntry.delete.mockImplementation(async ({ where }) => {
    const i = entries.findIndex((x) => x.id === where.id);
    return entries.splice(i, 1)[0];
  });
});

// Raw call — sends exactly what it is given (use for testing the create endpoint itself).
const postCustomer = (request, body, headers = asAdmin()) =>
  request.post('/api/customers', { headers, data: body });

// Test setup helper. Customers can no longer be created with an opening balance, but old data still has
// OPENING entries — so `opening_balance` / `product_ids` seed such a legacy entry straight into the fake DB.
// A mobile number is now mandatory, so one is filled in unless given.
const createCustomer = async (request, { opening_balance, product_ids = [], ...body }) => {
  const res = await postCustomer(request, { mobile: '9000000000', ...body });
  if (res.status() === 201 && opening_balance) {
    const customer = await res.json();
    entries.push({
      id: entries.length + 1, customer_id: customer.id, type: 'OPENING', signed_amount: opening_balance, payment_mode: null,
      note: 'Opening balance', entry_date: new Date(`${TODAY}T00:00:00.000Z`), reverses_entry_id: null, created_by: 1, created_at: new Date(),
      products: product_ids.map((product_id) => ({ product_id, product: { name: products.find((p) => p.id === product_id).name } })),
      creator: { username: 'admin' },
    });
  }
  return res;
};

// Reversals can no longer be created, but old data still has them: seed one the way the old endpoint stored it.
const seedReversal = (originalId) => {
  const original = entries.find((e) => e.id === originalId);
  entries.push({
    id: entries.length + 1, customer_id: original.customer_id, type: 'REVERSAL', signed_amount: -Number(original.signed_amount), payment_mode: null,
    note: `Reversal of entry #${originalId}`, entry_date: new Date(`${TODAY}T00:00:00.000Z`), reverses_entry_id: originalId, created_by: 1,
    created_at: new Date(), products: [], creator: { username: 'admin' },
  });
};

const addEntry = (request, id, body) =>
  request.post(`/api/customers/${id}/entries`, { headers: asAdmin(), data: body });

// ─── Access control ───────────────────────────────────────────────────────────

test.describe('access control', () => {

});

// ─── Create / list ────────────────────────────────────────────────────────────

test.describe('POST /api/customers', () => {








});


test.describe('customer created-by', () => {
  const asPriya = () => ({ Authorization: `Bearer ${makeToken(5, 'admin')}` });
  const list = async (request, qs = '') => (await request.get(`/api/customers${qs}`, { headers: asAdmin() })).json();




  test('customers created before this was tracked show no creator', async ({ request }) => {
    await createCustomer(request, { name: 'New One' });
    customers.push({ id: 2, name: 'Legacy', mobile: null, is_active: true, created_by: null, creator: null });
    const legacy = (await list(request)).customers.find((c) => c.name === 'Legacy');
    expect(legacy.created_by_name).toBeNull();
  });

});

test.describe('GET /api/customers — pagination and search', () => {
  const seed = async (request, n) => {
    for (let i = 1; i <= n; i++) {
      await createCustomer(request, { name: `Cust ${String(i).padStart(2, '0')}`, mobile: `90000000${String(i).padStart(2, '0')}`, opening_balance: 10 });
    }
  };
  const list = async (request, qs = '') => (await request.get(`/api/customers${qs}`, { headers: asAdmin() })).json();














});

const seedEntries2 = async (request) => { await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 1 }); await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 2 }); };

test.describe('GET /api/customers/:id/ledger — pagination', () => {
  const seedEntries = async (request, n) => {
    await createCustomer(request, { name: 'L' });
    for (let i = 1; i <= n; i++) {
      await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: i, entry_date: `2026-01-${String(i).padStart(2, '0')}`, note: `n${i}` });
    }
  };
  const ledgerPage = async (request, qs = '') => (await request.get(`/api/customers/1/ledger${qs}`, { headers: asAdmin() })).json();



  test('flags an entry as reversed even when its reversal is on another page', async ({ request }) => {
    await createCustomer(request, { name: 'R' });
    await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 10, entry_date: '2026-01-01', note: 'old' });
    seedReversal(1);
    await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 5, note: 'new' });
    const page2 = await ledgerPage(request, '?page=2&limit=2'); // newest first: new, reversal | old
    expect(page2.entries).toHaveLength(1);
    expect(page2.entries[0]).toMatchObject({ note: 'old', is_reversed: true });
  });

});

test.describe('GET /api/customers/:id/ledger — column filters', () => {
  const asPriya = () => ({ Authorization: `Bearer ${makeToken(5, 'admin')}` });
  const addAs = (request, headers, body) => request.post('/api/customers/1/entries', { headers, data: body });

  // Chronological: 01-10 credit 300 (admin, Milk), 02-10 credit 150 (priya, Curd), 03-10 payment 200 (priya), today opening 500 (admin)
  test.beforeEach(async ({ request }) => {
    await createCustomer(request, { name: 'F', opening_balance: 500 });
    await addAs(request, asAdmin(), { type: 'CREDIT_GIVEN', amount: 300, entry_date: '2026-01-10', product_ids: [10], note: 'Milk for wedding' });
    await addAs(request, asPriya(), { type: 'CREDIT_GIVEN', amount: 150, entry_date: '2026-02-10', product_ids: [12], note: 'Curd' });
    await addAs(request, asPriya(), { type: 'PAYMENT', amount: 200, payment_mode: 'CASH', entry_date: '2026-03-10', note: 'part payment' });
  });
  const get = async (request, qs = '') => (await request.get(`/api/customers/1/ledger${qs}`, { headers: asAdmin() })).json();
  const notes = (body) => body.entries.map((e) => e.note);





  test('flags a reversed entry even when its reversal is filtered out', async ({ request }) => {
    seedReversal(2);
    const body = await get(request, '?q=wedding');
    expect(body.entries[0]).toMatchObject({ note: 'Milk for wedding', is_reversed: true });
  });



});

// ─── Customer credit report ───────────────────────────────────────────────────

test.describe('GET /api/customers/report', () => {
  const asPriya = () => ({ Authorization: `Bearer ${makeToken(5, 'admin')}` });
  const report = async (request, qs = '') => (await request.get(`/api/customers/report${qs}`, { headers: asAdmin() })).json();
  const dbDate = (d) => new Date(`${d}T00:00:00.000Z`);

  // A = customer 1, B = customer 2.
  // admin: credit 400 to B on 10-10 (8 packets of milk), credit 300 + 20 to A on 10-15, payment 200 from A on 10-16
  // priya: credit 100 to B on 10-13, payment 50 from B on 10-16
  test.beforeEach(async ({ request }) => {
    await createCustomer(request, { name: 'A Anil', mobile: '9000000001' });
    await createCustomer(request, { name: 'B Bhanu', mobile: '9000000002' });
    await addEntry(request, 2, { type: 'CREDIT_GIVEN', amount: 400, entry_date: '2026-10-10', products: [{ product_id: 10, quantity: 8 }], note: 'bulk' });
    await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 300, entry_date: '2026-10-15' });
    await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 20, entry_date: '2026-10-15' });
    await addEntry(request, 1, { type: 'PAYMENT', amount: 200, payment_mode: 'UPI', entry_date: '2026-10-16' });
    const priya = (id, customer_id, type, amount, d) => entries.push({
      id, customer_id, type, signed_amount: type === 'PAYMENT' ? -amount : amount, payment_mode: type === 'PAYMENT' ? 'CASH' : null,
      note: null, entry_date: dbDate(d), reverses_entry_id: null, created_by: 5, created_at: new Date(), products: [], creator: { username: 'priya' },
    });
    priya(101, 2, 'CREDIT_GIVEN', 100, '2026-10-13');
    priya(102, 2, 'PAYMENT', 50, '2026-10-16');
  });




  test('leaves out opening balances and entries an old reversal cancelled', async ({ request }) => {
    entries.push({ id: 201, customer_id: 2, type: 'OPENING', signed_amount: 999, payment_mode: null, note: null, entry_date: dbDate('2026-10-12'), reverses_entry_id: null, created_by: 1, created_at: new Date(), products: [], creator: { username: 'admin' } });
    entries.push({ id: 202, customer_id: 1, type: 'REVERSAL', signed_amount: -100, payment_mode: null, note: null, entry_date: dbDate('2026-10-16'), reverses_entry_id: 101, created_by: 1, created_at: new Date(), products: [], creator: { username: 'admin' } });
    const body = await report(request, '?from=2026-10-10&to=2026-10-16');
    expect(body.rows.map((r) => r.amount)).not.toContain(999);
    expect(body.rows.map((r) => r.id)).not.toContain(101); // the cancelled credit
    expect(body.rows.map((r) => r.type)).not.toContain('REVERSAL');
    expect(body.totals).toEqual({ credit_given: 720, recovered: 250, entries: 5 });
  });




});

// ─── Customer statement ───────────────────────────────────────────────────────

test.describe('GET /api/customers/:id/statement', () => {
  const statement = async (request, qs = '', id = 1) => request.get(`/api/customers/${id}/statement${qs}`, { headers: asAdmin() });

  test.beforeEach(async ({ request }) => {
    await createCustomer(request, { name: 'A Anil', mobile: '9000000001' });
    await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 500, entry_date: '2026-10-10' });
    await addEntry(request, 1, { type: 'PAYMENT', amount: 100, payment_mode: 'CASH', entry_date: '2026-10-12' });
    await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 50, entry_date: '2026-10-15' });
    await addEntry(request, 1, { type: 'PAYMENT', amount: 200, payment_mode: 'UPI', entry_date: '2026-10-16' });
  });





});

// ─── Daily summary ────────────────────────────────────────────────────────────

test.describe('GET /api/customers/daily-summary', () => {
  const DAY = '2026-10-15';
  const summary = async (request, qs = '') => (await request.get(`/api/customers/daily-summary${qs}`, { headers: asAdmin() })).json();
  const rowFor = (body, name) => body.rows.find((r) => r.name === name);

  // A: opened 10-10 with 500, then 10-15: credits 300 + 20, payment 200, and a credit 50 on 10-16 (after the day)
  // B: credit 400 on 10-01, payment 150 on 10-15            C: credit 700 on 10-14 only (no activity on 10-15)
  test.beforeEach(async ({ request }) => {
    for (const [name, mobile] of [['B Bhanu', '9000000002'], ['A Anil', '9000000001'], ['C Chitra', '9000000003']]) await createCustomer(request, { name, mobile });
    const A = customers.find((c) => c.name === 'A Anil').id;
    const B = customers.find((c) => c.name === 'B Bhanu').id;
    const C = customers.find((c) => c.name === 'C Chitra').id;
    // The admin's customer order (drag and drop): A, B, C — the summary lists rows in this order.
    [A, B, C].forEach((id, i) => { customers.find((c) => c.id === id).display_order = i + 1; });
    const post = (id, body) => addEntry(request, id, body);
    await post(A, { type: 'CREDIT_GIVEN', amount: 500, entry_date: '2026-10-10' });
    await post(A, { type: 'CREDIT_GIVEN', amount: 300, entry_date: DAY });
    await post(A, { type: 'CREDIT_GIVEN', amount: 20, entry_date: DAY });
    await post(A, { type: 'PAYMENT', amount: 200, payment_mode: 'CASH', entry_date: DAY });
    await post(A, { type: 'CREDIT_GIVEN', amount: 50, entry_date: '2026-10-16' });
    await post(B, { type: 'CREDIT_GIVEN', amount: 400, entry_date: '2026-10-01' });
    await post(B, { type: 'PAYMENT', amount: 150, payment_mode: 'UPI', entry_date: DAY });
    await post(C, { type: 'CREDIT_GIVEN', amount: 700, entry_date: '2026-10-14' });
  });














  test('entries cancelled by an old reversal are left out of the day, and a customer left with nothing is not listed', async ({ request }) => {
    const cancel = (id) => entries.push({ id: entries.length + 1, customer_id: entries.find((e) => e.id === id).customer_id, type: 'REVERSAL', signed_amount: -Number(entries.find((e) => e.id === id).signed_amount), entry_date: new Date(`${DAY}T00:00:00.000Z`), reverses_entry_id: id, created_by: 1, products: [], creator: { username: 'admin' } });
    const bPayment = entries.find((e) => e.customer_id === 1 && e.type === 'PAYMENT').id;
    cancel(bPayment);
    const body = await summary(request, `?date=${DAY}`);
    expect(rowFor(body, 'B Bhanu')).toBeUndefined(); // only activity was cancelled
    expect(body.total_outstanding).toBe(1570 + 150); // the balance still includes every entry, like the ledger: the reversal puts the payment back
  });





});

test.describe('GET /api/customers', () => {
});

// ─── Entries ──────────────────────────────────────────────────────────────────

test.describe('POST /api/customers/:id/entries', () => {


















});

// ─── Reversal ─────────────────────────────────────────────────────────────────

test.describe('reversing entries is gone', () => {
  test('POST …/reverse no longer exists — entries are edited or deleted instead', async ({ request }) => {
    await createCustomer(request, { name: 'A', opening_balance: 500 });
    await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 200 });
    for (const id of [1, 2]) {
      expect((await request.post(`/api/customers/1/entries/${id}/reverse`, { headers: asAdmin(), data: {} })).status()).toBe(404);
    }
    expect(entries).toHaveLength(2);
  });

  test('old reversals still show up in the ledger as history, flagged on the entry they cancelled', async ({ request }) => {
    await createCustomer(request, { name: 'A', opening_balance: 500 });
    await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 200 });
    seedReversal(2);
    const ledger = await (await request.get('/api/customers/1/ledger', { headers: asAdmin() })).json();
    expect(ledger.balance).toBe(500);
    expect(ledger.entries.map((e) => [e.type, e.is_reversed])).toEqual([['REVERSAL', false], ['CREDIT_GIVEN', true], ['OPENING', false]]);
  });
});

// ─── Edit / delete a payment ──────────────────────────────────────────────────

test.describe('PUT and DELETE /api/customers/:id/entries/:entryId — payments', () => {
  // Chronological: 01-10 credit 300 → 300; 03-10 payment 200 → 100; today opening 500 → 600
  test.beforeEach(async ({ request }) => {
    await createCustomer(request, { name: 'P', opening_balance: 500 });
    await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 300, entry_date: '2026-01-10' });
    await addEntry(request, 1, { type: 'PAYMENT', amount: 200, payment_mode: 'CASH', entry_date: '2026-03-10', note: 'part' });
  });
  const PAYMENT = 3;
  const edit = (request, body, entryId = PAYMENT, customerId = 1) =>
    request.put(`/api/customers/${customerId}/entries/${entryId}`, { headers: asAdmin(), data: body });
  const remove = (request, entryId = PAYMENT, customerId = 1) =>
    request.delete(`/api/customers/${customerId}/entries/${entryId}`, { headers: asAdmin() });
  const balance = async (request) => (await (await request.get('/api/customers/1/ledger', { headers: asAdmin() })).json()).balance;
  const audit = (action) => auditLogs.filter((a) => a.action === action);








  test('a payment that was already reversed (old behaviour) can no longer be changed', async ({ request }) => {
    seedReversal(PAYMENT);
    expect((await edit(request, { note: 'x' })).status()).toBe(400);
    const del = await remove(request);
    expect(del.status()).toBe(400);
    expect((await del.json()).message).toMatch(/already reversed/i);
    expect(entries.find((e) => e.id === PAYMENT)).toBeTruthy();
  });




});

// ─── Edit / delete credits and the opening balance ────────────────────────────

test.describe('PUT and DELETE /api/customers/:id/entries/:entryId — credits and opening balance', () => {
  // Chronological: 01-10 credit 300 → 300; 03-10 payment 200 → 100; today opening 500 → 600
  test.beforeEach(async ({ request }) => {
    await createCustomer(request, { name: 'C', opening_balance: 500 });
    await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 300, entry_date: '2026-01-10', product_ids: [10], note: 'wedding' });
    await addEntry(request, 1, { type: 'PAYMENT', amount: 200, payment_mode: 'CASH', entry_date: '2026-03-10' });
  });
  const OPENING = 1;
  const CREDIT = 2;
  const edit = (request, body, entryId) => request.put(`/api/customers/1/entries/${entryId}`, { headers: asAdmin(), data: body });
  const remove = (request, entryId) => request.delete(`/api/customers/1/entries/${entryId}`, { headers: asAdmin() });
  const ledger = async (request) => (await request.get('/api/customers/1/ledger', { headers: asAdmin() })).json();
  const audit = (action) => auditLogs.filter((a) => a.action === action);
















  test('old reversal rows, and entries an old reversal cancelled, are read-only history', async ({ request }) => {
    seedReversal(OPENING);
    const reversalId = entries.length;
    for (const [id, pattern] of [[reversalId, /history/i], [OPENING, /already reversed/i]]) {
      const e = await edit(request, { note: 'x' }, id);
      expect(e.status()).toBe(400);
      expect((await e.json()).message).toMatch(pattern);
      const d = await remove(request, id);
      expect(d.status()).toBe(400);
      expect((await d.json()).message).toMatch(pattern);
    }
  });
});

// ─── Delete / restore ─────────────────────────────────────────────────────────

test.describe('DELETE and restore', () => {


});

// ─── Update ───────────────────────────────────────────────────────────────────

test.describe('PUT /api/customers/:id', () => {


});

// ─── Excess amount (advance) ──────────────────────────────────────────────────

test.describe('excess amount — a payment larger than what is owed is kept as an advance', () => {
  const pay = (request, id, amount, extra = {}) => addEntry(request, id, { type: 'PAYMENT', amount, payment_mode: 'CASH', ...extra });
  const ledgerOf = async (request, id = 1) => (await request.get(`/api/customers/${id}/ledger`, { headers: asAdmin() })).json();
  const list = async (request, qs = '') => (await request.get(`/api/customers${qs}`, { headers: asAdmin() })).json();
  const edit = (request, entryId, body, id = 1) => request.put(`/api/customers/${id}/entries/${entryId}`, { headers: asAdmin(), data: body });
  const remove = (request, entryId, id = 1) => request.delete(`/api/customers/${id}/entries/${entryId}`, { headers: asAdmin() });

  // Customer 1 owes 1000 (entry 1)
  test.beforeEach(async ({ request }) => {
    await createCustomer(request, { name: 'Owes', mobile: '9000000001' });
    await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 1000 });
  });











  test.describe('editing and deleting entries on a ledger that holds an advance', () => {
    // entry 1: credit 1000, entry 2: payment 1500 → −500
    test.beforeEach(async ({ request }) => { await pay(request, 1, 1500, { allow_excess: true }); });






  });

});

// ─── Duplicate customer names ─────────────────────────────────────────────────

test.describe('POST /api/customers — duplicate names', () => {

});


test.describe('customer display order', () => {
  const seed = () => {
    customers.push(
      { id: 1, name: 'Asha', mobile: '9876543210', is_active: true, display_order: 1, creator: null },
      { id: 2, name: 'Bala', mobile: '9876543211', is_active: true, display_order: 2, creator: null },
      { id: 3, name: 'Chitra', mobile: '9876543212', is_active: true, display_order: 3, creator: null },
      { id: 4, name: 'Dev', mobile: '9876543213', is_active: true, display_order: 4, creator: null },
    );
  };
  const reorder = (request, body, headers = asAdmin()) => request.patch('/api/customers/reorder', { headers, data: body });
  const listNames = async (request) => (await (await request.get('/api/customers', { headers: asAdmin() })).json()).customers.map((c) => c.name);








});
