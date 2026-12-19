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
  test('creates a customer from just a name and a mobile number', async ({ request }) => {
    const res = await postCustomer(request, { name: 'Ramesh', mobile: '9999999999' });
    expect(res.status()).toBe(201);
    expect(await res.json()).toMatchObject({ name: 'Ramesh', mobile: '9999999999', balance: 0, created_by: 1, created_by_name: 'admin', is_active: true });
    expect(entries).toHaveLength(0);
  });

  test('trims the name and the mobile number', async ({ request }) => {
    const body = await (await postCustomer(request, { name: '  Ramesh  ', mobile: '  9999999999 ' })).json();
    expect(body).toMatchObject({ name: 'Ramesh', mobile: '9999999999' });
  });

  test('the mobile number is mandatory', async ({ request }) => {
    for (const body of [{ name: 'A' }, { name: 'A', mobile: '' }, { name: 'A', mobile: '   ' }, { name: 'A', mobile: null }, { name: 'A', mobile: 9876543210 }]) {
      const res = await postCustomer(request, body);
      expect(res.status(), JSON.stringify(body)).toBe(400);
      expect((await res.json()).message).toMatch(/mobile number is required/i);
    }
    expect(customers).toHaveLength(0);
  });

  test('the name is mandatory', async ({ request }) => {
    for (const body of [{ mobile: '9999999999' }, { name: '  ', mobile: '9999999999' }]) {
      expect((await postCustomer(request, body)).status()).toBe(400);
    }
    expect(customers).toHaveLength(0);
  });

  test('accepts common mobile formats', async ({ request }) => {
    for (const [i, mobile] of ['9876543210', '+91 98765 43210', '98765-43210', '+919876543210'].entries()) {
      expect((await postCustomer(request, { name: `N${i}`, mobile })).status(), mobile).toBe(201);
    }
  });

  test('rejects mobile numbers that are not 10–15 digits', async ({ request }) => {
    for (const mobile of ['12345', 'abcdefghij', '98765 4321x', '+', '1234567890123456', '++919876543210', '987(654)3210']) {
      const res = await postCustomer(request, { name: 'A', mobile });
      expect(res.status(), mobile).toBe(400);
      expect((await res.json()).message).toMatch(/valid mobile number/i);
    }
    expect((await postCustomer(request, { name: 'A', mobile: '9'.repeat(21) })).status()).toBe(400);
    expect(customers).toHaveLength(0);
  });

  test('no longer takes an opening balance or products — an old client gets a clear 400, nothing is created', async ({ request }) => {
    for (const extra of [{ opening_balance: 500 }, { product_ids: [10] }, { opening_balance: 500, product_ids: [10] }]) {
      expect((await postCustomer(request, { name: 'A', mobile: '9999999999', ...extra })).status(), JSON.stringify(extra)).toBe(400);
    }
    expect(customers).toHaveLength(0);
    expect(entries).toHaveLength(0);
  });

  test('records who created it in the audit log', async ({ request }) => {
    await postCustomer(request, { name: 'Ramesh', mobile: '9999999999' });
    const log = auditLogs.find((a) => a.action === 'CUSTOMER_CREATED');
    expect(log).toMatchObject({ user_id: 1, table_name: 'customers', record_id: 1 });
    expect(JSON.parse(log.new_values)).toEqual({ name: 'Ramesh', mobile: '9999999999' });
  });

  test('returns 400 for a duplicate active name (case-insensitive)', async ({ request }) => {
    await createCustomer(request, { name: 'Ramesh' });
    const res = await postCustomer(request, { name: 'ramesh', mobile: '9999999999' });
    expect(res.status()).toBe(400);
    expect(customers).toHaveLength(1);
  });
});


test.describe('customer created-by', () => {
  const asPriya = () => ({ Authorization: `Bearer ${makeToken(5, 'admin')}` });
  const list = async (request, qs = '') => (await request.get(`/api/customers${qs}`, { headers: asAdmin() })).json();

  test('the create response names who created the customer, and it is stored on the row', async ({ request }) => {
    const res = await postCustomer(request, { name: 'Made By Admin', mobile: '9999999999' });
    expect(res.status()).toBe(201);
    const body = await res.json();
    expect(body).toMatchObject({ name: 'Made By Admin', created_by: 1, created_by_name: 'admin' });
    expect(body).not.toHaveProperty('creator');
    expect(customers[0].created_by).toBe(1);
  });

  test('records the person who is signed in, not always the admin', async ({ request }) => {
    const res = await postCustomer(request, { name: 'Made By Priya', mobile: '9999999999' }, asPriya());
    expect(await res.json()).toMatchObject({ created_by: 5, created_by_name: 'priya' });
  });

  test('the list shows the creator of each customer', async ({ request }) => {
    await createCustomer(request, { name: 'A One' });
    await postCustomer(request, { name: 'B Two', mobile: '9999999999' }, asPriya());
    const body = await list(request);
    expect(body.customers.map((c) => [c.name, c.created_by_name])).toEqual([['A One', 'admin'], ['B Two', 'priya']]);
    body.customers.forEach((c) => expect(c).not.toHaveProperty('creator'));
  });

  test('customers created before this was tracked show no creator', async ({ request }) => {
    await createCustomer(request, { name: 'New One' });
    customers.push({ id: 2, name: 'Legacy', mobile: null, is_active: true, created_by: null, creator: null });
    const legacy = (await list(request)).customers.find((c) => c.name === 'Legacy');
    expect(legacy.created_by_name).toBeNull();
  });

  test('a failed create (duplicate name) stores nothing', async ({ request }) => {
    await createCustomer(request, { name: 'Dup' });
    expect((await createCustomer(request, { name: 'dup' })).status()).toBe(400);
    expect(customers).toHaveLength(1);
  });
});

test.describe('GET /api/customers — pagination and search', () => {
  const seed = async (request, n) => {
    for (let i = 1; i <= n; i++) {
      await createCustomer(request, { name: `Cust ${String(i).padStart(2, '0')}`, mobile: `90000000${String(i).padStart(2, '0')}`, opening_balance: 10 });
    }
  };
  const list = async (request, qs = '') => (await request.get(`/api/customers${qs}`, { headers: asAdmin() })).json();

  test('returns the first page with metadata, ordered by name', async ({ request }) => {
    await seed(request, 7);
    const body = await list(request, '?page=1&limit=3');
    expect(body.customers.map((c) => c.name)).toEqual(['Cust 01', 'Cust 02', 'Cust 03']);
    expect(body.pagination).toEqual({ total: 7, page: 1, limit: 3, totalPages: 3 });
  });

  test('returns later pages, including a short last page', async ({ request }) => {
    await seed(request, 7);
    expect((await list(request, '?page=2&limit=3')).customers.map((c) => c.name)).toEqual(['Cust 04', 'Cust 05', 'Cust 06']);
    expect((await list(request, '?page=3&limit=3')).customers.map((c) => c.name)).toEqual(['Cust 07']);
  });

  test('clamps a page past the end to the last page', async ({ request }) => {
    await seed(request, 4);
    const body = await list(request, '?page=99&limit=3');
    expect(body.pagination.page).toBe(2);
    expect(body.customers.map((c) => c.name)).toEqual(['Cust 04']);
  });

  test('defaults to 25 per page, caps the limit at 100 and ignores junk values', async ({ request }) => {
    await seed(request, 3);
    expect((await list(request)).pagination).toMatchObject({ page: 1, limit: 25 });
    expect((await list(request, '?limit=5000')).pagination.limit).toBe(100);
    expect((await list(request, '?page=abc&limit=-4')).pagination).toMatchObject({ page: 1, limit: 1 });
    expect((await list(request, '?page=0&limit=zzz')).pagination).toMatchObject({ page: 1, limit: 25 });
  });

  test('balances are those of the page rows, while total outstanding covers every active customer', async ({ request }) => {
    await seed(request, 5); // 10 each
    const body = await list(request, '?page=1&limit=2');
    expect(body.customers.map((c) => c.balance)).toEqual([10, 10]);
    expect(body.total_outstanding).toBe(50);
  });

  test('search is applied on the server by name or mobile and paginates the matches', async ({ request }) => {
    await seed(request, 12);
    const byName = await list(request, '?search=cust 1&limit=5'); // Cust 10, 11, 12
    expect(byName.customers.map((c) => c.name)).toEqual(['Cust 10', 'Cust 11', 'Cust 12']);
    expect(byName.pagination.total).toBe(3);
    const byMobile = await list(request, '?search=9000000005');
    expect(byMobile.customers.map((c) => c.name)).toEqual(['Cust 05']);
    expect(byMobile.total_outstanding).toBe(120); // total is not narrowed by the search
  });

  test('deleted customers are excluded from the page and the total unless asked for', async ({ request }) => {
    await seed(request, 3);
    customers[0].is_active = false;
    const hidden = await list(request);
    expect(hidden.pagination.total).toBe(2);
    expect(hidden.total_outstanding).toBe(20);
    const shown = await list(request, '?include_inactive=true');
    expect(shown.pagination.total).toBe(3);
    expect(shown.total_outstanding).toBe(20);
  });

  test('status=pending lists only customers who owe money; status=cleared the rest, and both page correctly', async ({ request }) => {
    await seed(request, 5); // 10 each
    await addEntry(request, 2, { type: 'PAYMENT', amount: 10, payment_mode: 'CASH' }); // Cust 02 clears
    await addEntry(request, 4, { type: 'PAYMENT', amount: 10, payment_mode: 'CASH' }); // Cust 04 clears
    const pending = await list(request, '?status=pending&limit=2&page=2');
    expect(pending.customers.map((c) => c.name)).toEqual(['Cust 05']);
    expect(pending.pagination).toEqual({ total: 3, page: 2, limit: 2, totalPages: 2 });
    const cleared = await list(request, '?status=cleared');
    expect(cleared.customers.map((c) => [c.name, c.balance])).toEqual([['Cust 02', 0], ['Cust 04', 0]]);
    expect(cleared.pagination.total).toBe(2);
  });

  test('a customer with no entries counts as cleared, and the filter combines with search', async ({ request }) => {
    await seed(request, 3);
    await createCustomer(request, { name: 'Zero Balance', mobile: '9111111111' });
    const cleared = await list(request, '?status=cleared');
    expect(cleared.customers.map((c) => c.name)).toEqual(['Zero Balance']);
    const searched = await list(request, '?status=pending&search=cust 0');
    expect(searched.customers.map((c) => c.name)).toEqual(['Cust 01', 'Cust 02', 'Cust 03']);
    expect((await list(request, '?status=pending&search=zero')).customers).toEqual([]);
  });

  test('pending_count counts every active customer who owes, ignoring search and status', async ({ request }) => {
    await seed(request, 4);
    await addEntry(request, 1, { type: 'PAYMENT', amount: 10, payment_mode: 'CASH' });
    customers[3].is_active = false; // a deleted customer is not counted
    expect((await list(request)).pending_count).toBe(2);
    expect((await list(request, '?search=cust 02&status=cleared')).pending_count).toBe(2);
  });

  test('activity=credit_today / recovery_today lists only customers with such an entry dated today, with today\'s amount', async ({ request }) => {
    await seed(request, 4); // 10 each
    await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 30, entry_date: TODAY });
    await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 20, entry_date: TODAY });
    await addEntry(request, 2, { type: 'CREDIT_GIVEN', amount: 99, entry_date: '2026-01-01' }); // not today
    await addEntry(request, 3, { type: 'PAYMENT', amount: 10, payment_mode: 'CASH', entry_date: TODAY });
    const credit = await list(request, '?activity=credit_today');
    expect(credit.customers.map((c) => [c.name, c.today_amount, c.balance])).toEqual([['Cust 01', 50, 60]]);
    expect(credit.pagination.total).toBe(1);
    const recovery = await list(request, '?activity=recovery_today');
    expect(recovery.customers.map((c) => [c.name, c.today_amount])).toEqual([['Cust 03', 10]]);
    expect((await list(request)).customers[0]).not.toHaveProperty('today_amount');
  });

  test('activity combines with status and search, and ignores a cancelled entry', async ({ request }) => {
    await seed(request, 3);
    await addEntry(request, 1, { type: 'PAYMENT', amount: 10, payment_mode: 'CASH', entry_date: TODAY }); // clears Cust 01
    await addEntry(request, 2, { type: 'PAYMENT', amount: 4, payment_mode: 'CASH', entry_date: TODAY });
    const both = await list(request, '?activity=recovery_today&status=cleared');
    expect(both.customers.map((c) => c.name)).toEqual(['Cust 01']);
    expect((await list(request, '?activity=recovery_today&search=cust 02')).customers.map((c) => c.name)).toEqual(['Cust 02']);
    seedReversal(entries.find((e) => e.customer_id === 2 && e.type === 'PAYMENT').id);
    expect((await list(request, '?activity=recovery_today')).customers.map((c) => c.name)).toEqual(['Cust 01']);
  });

  test('rejects an unknown activity with 400 and treats a blank one as no filter', async ({ request }) => {
    await seed(request, 2);
    const res = await request.get('/api/customers?activity=bogus', { headers: asAdmin() });
    expect(res.status()).toBe(400);
    expect((await res.json()).message).toMatch(/credit_today.*recovery_today/);
    expect((await list(request, '?activity=')).pagination.total).toBe(2);
  });

  test('rejects an unknown status with 400 and treats a blank one as no filter', async ({ request }) => {
    await seed(request, 2);
    const res = await request.get('/api/customers?status=bogus', { headers: asAdmin() });
    expect(res.status()).toBe(400);
    expect((await res.json()).message).toMatch(/pending.*cleared/);
    expect((await list(request, '?status=')).pagination.total).toBe(2);
  });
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

  test('returns the newest entries first with running balances over the full history', async ({ request }) => {
    await seedEntries(request, 7); // amounts 1..7, balance after n entries = n(n+1)/2
    const body = await ledgerPage(request, '?page=1&limit=3');
    expect(body.entries.map((e) => e.note)).toEqual(['n7', 'n6', 'n5']);
    expect(body.entries.map((e) => e.running_balance)).toEqual([28, 21, 15]);
    expect(body.balance).toBe(28);
    expect(body.pagination).toEqual({ total: 7, page: 1, limit: 3, totalPages: 3 });
  });

  test('later pages keep the correct running balance, last page is short', async ({ request }) => {
    await seedEntries(request, 7);
    const second = await ledgerPage(request, '?page=2&limit=3');
    expect(second.entries.map((e) => [e.note, e.running_balance])).toEqual([['n4', 10], ['n3', 6], ['n2', 3]]);
    const third = await ledgerPage(request, '?page=3&limit=3');
    expect(third.entries.map((e) => [e.note, e.running_balance])).toEqual([['n1', 1]]);
  });

  test('flags an entry as reversed even when its reversal is on another page', async ({ request }) => {
    await createCustomer(request, { name: 'R' });
    await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 10, entry_date: '2026-01-01', note: 'old' });
    seedReversal(1);
    await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 5, note: 'new' });
    const page2 = await ledgerPage(request, '?page=2&limit=2'); // newest first: new, reversal | old
    expect(page2.entries).toHaveLength(1);
    expect(page2.entries[0]).toMatchObject({ note: 'old', is_reversed: true });
  });

  test('an empty ledger returns no rows and a single page; a page past the end is clamped', async ({ request }) => {
    await createCustomer(request, { name: 'E' });
    const empty = await ledgerPage(request, '?page=4');
    expect(empty.entries).toEqual([]);
    expect(empty.pagination).toEqual({ total: 0, page: 1, limit: 25, totalPages: 1 });
    await seedEntries2(request);
    const clamped = await ledgerPage(request, '?page=50&limit=1');
    expect(clamped.pagination.page).toBe(clamped.pagination.totalPages);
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

  test('without filters returns everything plus the dropdown options', async ({ request }) => {
    const body = await get(request);
    expect(body.entries_total).toBe(4);
    expect(body.pagination.total).toBe(4);
    expect(body.filter_options).toEqual({
      users: [{ id: 1, name: 'admin' }, { id: 5, name: 'priya' }],
      products: [{ id: 12, name: 'Curd 1kg' }, { id: 10, name: 'Milk 500ml' }],
    });
  });

  test('filters by type and keeps the true running balance and full total', async ({ request }) => {
    const body = await get(request, '?type=CREDIT_GIVEN');
    expect(notes(body)).toEqual(['Curd', 'Milk for wedding']);
    expect(body.entries.map((e) => e.running_balance)).toEqual([450, 300]);
    expect(body.balance).toBe(750);
    expect(body.pagination.total).toBe(2);
    expect(body.entries_total).toBe(4);
  });

  test('filters by date range, person, product, note text and amount', async ({ request }) => {
    expect(notes(await get(request, '?from=2026-02-01&to=2026-03-31'))).toEqual(['part payment', 'Curd']);
    expect(notes(await get(request, '?created_by=5'))).toEqual(['part payment', 'Curd']);
    expect(notes(await get(request, '?product_id=10'))).toEqual(['Milk for wedding']);
    expect(notes(await get(request, '?q=CURD'))).toEqual(['Curd']);
    expect(notes(await get(request, '?min_amount=200&max_amount=300'))).toEqual(['part payment', 'Milk for wedding']);
  });

  test('combines filters, paginates the matches and clamps the page', async ({ request }) => {
    expect(notes(await get(request, '?type=CREDIT_GIVEN&created_by=5'))).toEqual(['Curd']);
    const p2 = await get(request, '?created_by=5&limit=1&page=2');
    expect(notes(p2)).toEqual(['Curd']);
    expect(p2.pagination).toEqual({ total: 2, page: 2, limit: 1, totalPages: 2 });
    expect((await get(request, '?created_by=5&limit=1&page=9')).pagination.page).toBe(2);
  });

  test('flags a reversed entry even when its reversal is filtered out', async ({ request }) => {
    seedReversal(2);
    const body = await get(request, '?q=wedding');
    expect(body.entries[0]).toMatchObject({ note: 'Milk for wedding', is_reversed: true });
  });

  test('a filter that matches nothing returns no rows but still the options and totals', async ({ request }) => {
    const body = await get(request, '?q=zzz');
    expect(body.entries).toEqual([]);
    expect(body.pagination).toEqual({ total: 0, page: 1, limit: 25, totalPages: 1 });
    expect(body.entries_total).toBe(4);
    expect(body.filter_options.users).toHaveLength(2);
  });

  test('ignores blank filter values', async ({ request }) => {
    expect((await get(request, '?type=&q=%20&from=')).pagination.total).toBe(4);
  });

  test('rejects invalid filter values with 400', async ({ request }) => {
    for (const qs of ['?type=BOGUS', '?from=2026-02-30', '?from=2026-13-45', '?from=2026-04-01&to=2026-03-01', '?product_id=abc', '?created_by=0', '?min_amount=-1', '?min_amount=9&max_amount=1']) {
      const res = await request.get(`/api/customers/1/ledger${qs}`, { headers: asAdmin() });
      expect(res.status(), qs).toBe(400);
    }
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

  test('lists every credit and payment in the range with customer, products, quantity, mode and who added it', async ({ request }) => {
    const body = await report(request, '?from=2026-10-10&to=2026-10-16');
    expect(body).toMatchObject({ from: '2026-10-10', to: '2026-10-16', created_by: null });
    expect(body.rows.map((r) => [r.entry_date, r.customer_name, r.type, r.amount, r.created_by_name])).toEqual([
      ['2026-10-10', 'B Bhanu', 'CREDIT_GIVEN', 400, 'admin'],
      ['2026-10-13', 'B Bhanu', 'CREDIT_GIVEN', 100, 'priya'],
      ['2026-10-15', 'A Anil', 'CREDIT_GIVEN', 300, 'admin'],
      ['2026-10-15', 'A Anil', 'CREDIT_GIVEN', 20, 'admin'],
      ['2026-10-16', 'A Anil', 'PAYMENT', 200, 'admin'],
      ['2026-10-16', 'B Bhanu', 'PAYMENT', 50, 'priya'],
    ]);
    expect(body.rows[0]).toMatchObject({ customer_id: 2, customer_mobile: '9000000002', note: 'bulk', products: [{ id: 10, name: 'Milk 500ml', unit: 'Packets', quantity: 8 }] });
    expect(body.rows[4]).toMatchObject({ payment_mode: 'UPI' });
    expect(body.totals).toEqual({ credit_given: 820, recovered: 250, entries: 6 });
  });

  test('filters by the person who added the entries: only their credit and recovery, and the dropdown still lists everyone', async ({ request }) => {
    const body = await report(request, '?from=2026-10-10&to=2026-10-16&created_by=5');
    expect(body.created_by).toBe(5);
    expect(body.rows.map((r) => [r.customer_name, r.type, r.amount])).toEqual([['B Bhanu', 'CREDIT_GIVEN', 100], ['B Bhanu', 'PAYMENT', 50]]);
    expect(body.totals).toEqual({ credit_given: 100, recovered: 50, entries: 2 });
    expect(body.filter_options.users).toEqual([{ id: 1, name: 'admin' }, { id: 5, name: 'priya' }]);
  });

  test('only counts entries dated inside the range (both ends included); defaults to today', async ({ request }) => {
    const body = await report(request, '?from=2026-10-16&to=2026-10-16');
    expect(body.rows.map((r) => r.amount)).toEqual([200, 50]);
    await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 70 });
    const today = await report(request);
    expect(today).toMatchObject({ from: TODAY, to: TODAY });
    expect(today.rows.map((r) => r.amount)).toEqual([70]);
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

  test('pages the rows but the totals cover the whole range', async ({ request }) => {
    const first = await report(request, '?from=2026-10-10&to=2026-10-16&limit=4');
    expect(first.rows).toHaveLength(4);
    expect(first.pagination).toEqual({ total: 6, page: 1, limit: 4, totalPages: 2 });
    expect(first.totals).toEqual({ credit_given: 820, recovered: 250, entries: 6 });
    const second = await report(request, '?from=2026-10-10&to=2026-10-16&limit=4&page=2');
    expect(second.rows).toHaveLength(2);
    expect(second.rows.at(-1).amount).toBe(50);
  });

  test('an empty range returns no rows and zero totals', async ({ request }) => {
    const body = await report(request, '?from=2026-09-01&to=2026-09-02');
    expect(body.rows).toEqual([]);
    expect(body.totals).toEqual({ credit_given: 0, recovered: 0, entries: 0 });
    expect(body.pagination.total).toBe(0);
  });

  test('rejects bad dates, a reversed or future range, and a bad added-by id', async ({ request }) => {
    for (const qs of ['?from=abc', '?to=2026-02-30', '?from=10/15/2026', '?from=2026-10-17&to=2026-10-10', '?to=2999-01-01', '?created_by=abc', '?created_by=0', '?created_by=-3', '?created_by=1.5']) {
      expect((await request.get(`/api/customers/report${qs}`, { headers: asAdmin() })).status(), qs).toBe(400);
    }
  });

  test('is admin only', async ({ request }) => {
    expect((await request.get('/api/customers/report', { headers: { Authorization: `Bearer ${makeSalespersonToken()}` } })).status()).toBe(403);
    expect((await request.get('/api/customers/report')).status()).toBe(403);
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

  test('carries the opening balance in, lists the range with running balances, and closes correctly', async ({ request }) => {
    const res = await statement(request, '?from=2026-10-12&to=2026-10-15');
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ from: '2026-10-12', to: '2026-10-15', opening_balance: 500, closing_balance: 450 });
    expect(body.customer).toMatchObject({ id: 1, name: 'A Anil' });
    expect(body.entries.map((e) => [e.entry_date, e.type, e.amount, e.running_balance])).toEqual([
      ['2026-10-12', 'PAYMENT', 100, 400],
      ['2026-10-15', 'CREDIT_GIVEN', 50, 450],
    ]);
    expect(body.totals).toEqual({ credit_given: 50, received: 100, entries: 2 });
  });

  test('a range before any entry has a zero opening balance; an empty range keeps the balance flat', async ({ request }) => {
    const early = await (await statement(request, '?from=2026-09-01&to=2026-10-10')).json();
    expect(early).toMatchObject({ opening_balance: 0, closing_balance: 500 });
    const quiet = await (await statement(request, '?from=2026-10-13&to=2026-10-14')).json();
    expect(quiet).toMatchObject({ opening_balance: 400, closing_balance: 400, entries: [], totals: { credit_given: 0, received: 0, entries: 0 } });
  });

  test('defaults to today', async ({ request }) => {
    const body = await (await statement(request)).json();
    expect(body).toMatchObject({ from: TODAY, to: TODAY, opening_balance: 250, closing_balance: 250 });
  });

  test('rejects bad dates, a reversed or future range and a bad id; unknown customer is 404', async ({ request }) => {
    for (const qs of ['?from=abc', '?to=2026-02-30', '?from=2026-10-17&to=2026-10-10', '?to=2999-01-01']) {
      expect((await statement(request, qs)).status(), qs).toBe(400);
    }
    expect((await statement(request, '', 'abc')).status()).toBe(400);
    expect((await statement(request, '', 999)).status()).toBe(404);
  });

  test('is admin only', async ({ request }) => {
    expect((await request.get('/api/customers/1/statement', { headers: { Authorization: `Bearer ${makeSalespersonToken()}` } })).status()).toBe(403);
    expect((await request.get('/api/customers/1/statement')).status()).toBe(403);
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

  test('lists each customer with activity that day: credit given, recovered, and what they owe by the end of it', async ({ request }) => {
    const body = await summary(request, `?date=${DAY}`);
    expect(body.date).toBe(DAY);
    expect(body.rows).toEqual([
      { customer_id: 2, name: 'A Anil', mobile: '9000000001', credit_given: 320, recovered: 200, balance_owed: 620 }, // 500 + 320 − 200; the 10-16 credit is not counted yet
      { customer_id: 1, name: 'B Bhanu', mobile: '9000000002', credit_given: 0, recovered: 150, balance_owed: 250 },
    ]);
  });

  test('has totals, and the outstanding of every active customer including those with no activity', async ({ request }) => {
    const body = await summary(request, `?date=${DAY}`);
    expect(body.totals).toEqual({ credit_given: 320, recovered: 350, balance_owed: 870, advance_held: 0 }); // listed customers only
    expect(body.total_outstanding).toBe(1570); // 620 + 250 + 700 (Chitra owes too, she just had no activity)
  });

  test('a customer with no activity that day is not listed', async ({ request }) => {
    expect(rowFor(await summary(request, `?date=${DAY}`), 'C Chitra')).toBeUndefined();
    const other = await summary(request, '?date=2026-10-14');
    expect(other.rows.map((r) => [r.name, r.credit_given, r.recovered, r.balance_owed])).toEqual([['C Chitra', 700, 0, 700]]);
  });

  test('view=credit lists only customers who took credit, with their products and who added it; cards keep whole-day figures', async ({ request }) => {
    const A = customers.find((c) => c.name === 'A Anil').id;
    await addEntry(request, A, { type: 'CREDIT_GIVEN', amount: 40, entry_date: DAY, products: [{ product_id: 10, quantity: 4 }, { product_id: 12 }] });
    await addEntry(request, A, { type: 'CREDIT_GIVEN', amount: 10, entry_date: DAY, products: [{ product_id: 10, quantity: 1.5 }] });
    const body = await summary(request, `?date=${DAY}&view=credit`);
    expect(body.view).toBe('credit');
    expect(body.rows).toEqual([
      { customer_id: A, name: 'A Anil', mobile: '9000000001', credit_given: 370, recovered: 200, balance_owed: 670,
        products: [{ id: 10, name: 'Milk 500ml', unit: 'Packets', quantity: 5.5 }, { id: 12, name: 'Curd 1kg', unit: 'Liters', quantity: null }],
        added_by: ['admin'] },
    ]);
    expect(body.pagination.total).toBe(1);
    expect(body.totals).toEqual({ credit_given: 370, recovered: 350, balance_owed: 670, advance_held: 0 });
  });

  test('view=recovery lists only customers who paid, with the payment modes and who took them', async ({ request }) => {
    const A = customers.find((c) => c.name === 'A Anil').id;
    await addEntry(request, A, { type: 'PAYMENT', amount: 20, payment_mode: 'UPI', entry_date: DAY });
    const body = await summary(request, `?date=${DAY}&view=recovery`);
    expect(body.rows.map((r) => [r.name, r.recovered, r.payment_modes, r.added_by])).toEqual([
      ['A Anil', 220, ['CASH', 'UPI'], ['admin']],
      ['B Bhanu', 150, ['UPI'], ['admin']],
    ]);
    expect(body.rows[0]).not.toHaveProperty('products');
    expect(body.totals.recovered).toBe(370);
  });

  test('a view pages only its own rows, and an empty view is just empty', async ({ request }) => {
    const first = await summary(request, `?date=${DAY}&view=recovery&limit=1`);
    expect(first.rows.map((r) => r.name)).toEqual(['A Anil']);
    expect(first.pagination).toEqual({ total: 2, page: 1, limit: 1, totalPages: 2 });
    const none = await summary(request, '?date=2026-10-14&view=recovery');
    expect(none.rows).toEqual([]);
    expect(none.totals.credit_given).toBe(700);
  });

  test('no view (or a blank one) keeps the combined list and adds no detail; an unknown view is a 400', async ({ request }) => {
    const all = await summary(request, `?date=${DAY}&view=`);
    expect(all.view).toBeNull();
    expect(all.rows.map((r) => r.name)).toEqual(['A Anil', 'B Bhanu']);
    expect(all.rows[0]).not.toHaveProperty('added_by');
    const res = await request.get(`/api/customers/daily-summary?date=${DAY}&view=bogus`, { headers: asAdmin() });
    expect(res.status()).toBe(400);
    expect((await res.json()).message).toMatch(/credit.*recovery/);
  });

  test('rows follow the customer order the admin set, not the name', async ({ request }) => {
    expect((await summary(request, `?date=${DAY}`)).rows.map((r) => r.name)).toEqual(['A Anil', 'B Bhanu']);
    customers.find((c) => c.name === 'B Bhanu').display_order = 0; // admin moved Bhanu to the top
    const body = await summary(request, `?date=${DAY}`);
    expect(body.rows.map((r) => r.name)).toEqual(['B Bhanu', 'A Anil']);
    expect(body.rows[0]).not.toHaveProperty('display_order');
  });

  test('customers with the same position (or none) fall back to name order', async ({ request }) => {
    customers.forEach((c) => { delete c.display_order; });
    expect((await summary(request, `?date=${DAY}`)).rows.map((r) => r.name)).toEqual(['A Anil', 'B Bhanu']);
  });

  test('pages the rows but keeps totals and outstanding for the whole day', async ({ request }) => {
    const first = await summary(request, `?date=${DAY}&limit=1`);
    expect(first.rows.map((r) => r.name)).toEqual(['A Anil']);
    expect(first.pagination).toEqual({ total: 2, page: 1, limit: 1, totalPages: 2 });
    expect(first.totals).toEqual({ credit_given: 320, recovered: 350, balance_owed: 870, advance_held: 0 }); // both customers, not just this page
    expect(first.total_outstanding).toBe(1570);
    const second = await summary(request, `?date=${DAY}&limit=1&page=2`);
    expect(second.rows.map((r) => r.name)).toEqual(['B Bhanu']);
    expect(second.pagination.page).toBe(2);
  });

  test('a page past the end is clamped to the last page; the default page size is 25', async ({ request }) => {
    const past = await summary(request, `?date=${DAY}&limit=1&page=9`);
    expect(past.pagination.page).toBe(2);
    expect(past.rows.map((r) => r.name)).toEqual(['B Bhanu']);
    expect((await summary(request, `?date=${DAY}`)).pagination).toEqual({ total: 2, page: 1, limit: 25, totalPages: 1 });
  });

  test('defaults to today (India) and includes entries dated today', async ({ request }) => {
    await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 80 });
    await addEntry(request, 1, { type: 'PAYMENT', amount: 30, payment_mode: 'CASH' });
    const body = await summary(request);
    expect(body.date).toBe(TODAY);
    expect(body.rows).toEqual([{ customer_id: 1, name: 'B Bhanu', mobile: '9000000002', credit_given: 80, recovered: 30, balance_owed: 300 }]); // 400 + 80 − 150 − 30 → 300
  });

  test('an opening balance is not "credit given" that day, but it is part of what they owe', async ({ request }) => {
    const opening = { id: entries.length + 1, customer_id: 1, type: 'OPENING', signed_amount: 1000, entry_date: new Date(`${DAY}T00:00:00.000Z`), reverses_entry_id: null, created_by: 1, products: [], creator: { username: 'admin' } };
    entries.push(opening);
    const row = rowFor(await summary(request, `?date=${DAY}`), 'B Bhanu');
    expect(row).toMatchObject({ credit_given: 0, recovered: 150, balance_owed: 1250 });
  });

  test('entries cancelled by an old reversal are left out of the day, and a customer left with nothing is not listed', async ({ request }) => {
    const cancel = (id) => entries.push({ id: entries.length + 1, customer_id: entries.find((e) => e.id === id).customer_id, type: 'REVERSAL', signed_amount: -Number(entries.find((e) => e.id === id).signed_amount), entry_date: new Date(`${DAY}T00:00:00.000Z`), reverses_entry_id: id, created_by: 1, products: [], creator: { username: 'admin' } });
    const bPayment = entries.find((e) => e.customer_id === 1 && e.type === 'PAYMENT').id;
    cancel(bPayment);
    const body = await summary(request, `?date=${DAY}`);
    expect(rowFor(body, 'B Bhanu')).toBeUndefined(); // only activity was cancelled
    expect(body.total_outstanding).toBe(1570 + 150); // the balance still includes every entry, like the ledger: the reversal puts the payment back
  });

  test('an empty day returns no rows, zero totals and still the overall outstanding', async ({ request }) => {
    const body = await summary(request, '?date=2026-09-01');
    expect(body.rows).toEqual([]);
    expect(body.totals).toEqual({ credit_given: 0, recovered: 0, balance_owed: 0, advance_held: 0 });
    expect(body.total_outstanding).toBe(0); // nothing existed yet on 09-01
  });

  test('a deleted customer with activity is listed but not counted in the overall outstanding', async ({ request }) => {
    customers.find((c) => c.name === 'A Anil').is_active = false;
    const body = await summary(request, `?date=${DAY}`);
    expect(rowFor(body, 'A Anil')).toBeTruthy();
    expect(body.total_outstanding).toBe(250 + 700);
  });

  test('adds money exactly (no floating-point drift)', async ({ request }) => {
    const C = customers.find((c) => c.name === 'C Chitra').id;
    await addEntry(request, C, { type: 'CREDIT_GIVEN', amount: 0.1, entry_date: DAY });
    await addEntry(request, C, { type: 'CREDIT_GIVEN', amount: 0.2, entry_date: DAY });
    expect(rowFor(await summary(request, `?date=${DAY}`), 'C Chitra')).toMatchObject({ credit_given: 0.3, balance_owed: 700.3 });
  });

  test('rejects a bad, ambiguous or future date', async ({ request }) => {
    for (const qs of ['?date=abc', '?date=2026-02-30', '?date=10/15/2026', '?date=October%2015,%202026', '?date=2026-10-15T10:00:00Z', '?date=2999-01-01', '?date=2026-10-15&date=2026-10-14', '?date=']) {
      const res = await request.get(`/api/customers/daily-summary${qs}`, { headers: asAdmin() });
      expect(res.status(), qs).toBe(400);
    }
  });

  test('is admin only', async ({ request }) => {
    expect((await request.get('/api/customers/daily-summary', { headers: { Authorization: `Bearer ${makeSalespersonToken()}` } })).status()).toBe(403);
    expect((await request.get('/api/customers/daily-summary')).status()).toBe(403);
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
    expect(ledger.entries.map((e) => e.running_balance)).toEqual([600, 1000]); // newest first
  });

  test('records several products on a credit and returns them in the ledger', async ({ request }) => {
    await createCustomer(request, { name: 'A' });
    const res = await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 250, product_ids: [10, 12], note: 'Two crates\nfor the wedding' });
    expect(res.status()).toBe(201);
    expect(await res.json()).toMatchObject({
      products: [{ id: 10, name: 'Milk 500ml', unit: 'Packets', quantity: null }, { id: 12, name: 'Curd 1kg', unit: 'Liters', quantity: null }],
      created_by_name: 'admin',
    });

    const ledger = await (await request.get('/api/customers/1/ledger', { headers: asAdmin() })).json();
    expect(ledger.entries[0]).toMatchObject({ created_by_name: 'admin', note: 'Two crates\nfor the wedding' });
    expect(ledger.entries[0].products.map((p) => p.name)).toEqual(['Milk 500ml', 'Curd 1kg']);
  });

  test('records a quantity per product (in the product\'s own unit) and returns it with the unit', async ({ request }) => {
    await createCustomer(request, { name: 'A' });
    const res = await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 250, products: [{ product_id: 10, quantity: 4 }, { product_id: 12, quantity: 1.5 }] });
    expect(res.status()).toBe(201);
    expect((await res.json()).products).toEqual([
      { id: 10, name: 'Milk 500ml', unit: 'Packets', quantity: 4 },
      { id: 12, name: 'Curd 1kg', unit: 'Liters', quantity: 1.5 },
    ]);
    const ledger = await (await request.get('/api/customers/1/ledger', { headers: asAdmin() })).json();
    expect(ledger.entries[0].products.map((p) => p.quantity)).toEqual([4, 1.5]);
    const [log] = auditLogs.filter((a) => a.action === 'LEDGER_ENTRY_CREATED');
    expect(JSON.parse(log.new_values)).toMatchObject({ product_ids: [10, 12], products: [{ product_id: 10, quantity: 4 }, { product_id: 12, quantity: 1.5 }] });
  });

  test('the quantity is optional, and plain product_ids (older clients) mean no quantity', async ({ request }) => {
    await createCustomer(request, { name: 'A' });
    const a = await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 10, products: [{ product_id: 10 }, { product_id: 12, quantity: null }] });
    expect((await a.json()).products.map((p) => p.quantity)).toEqual([null, null]);
    const b = await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 10, product_ids: [10] });
    expect((await b.json()).products[0].quantity).toBeNull();
  });

  test('rejects a bad quantity, a repeated product, both product formats at once, and quantities on a payment', async ({ request }) => {
    await createCustomer(request, { name: 'A' });
    await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 500 });
    const bad = [
      { products: [{ product_id: 10, quantity: 0 }] },
      { products: [{ product_id: 10, quantity: -2 }] },
      { products: [{ product_id: 10, quantity: '3' }] },
      { products: [{ product_id: 10, quantity: 1.2345 }] },
      { products: [{ product_id: 10, quantity: 1000000 }] },
      { products: [{ product_id: 10, quantity: 1 }, { product_id: 10, quantity: 2 }] },
      { products: [{ product_id: 10, quantity: 1 }], product_ids: [10] },
    ];
    for (const extra of bad) {
      const res = await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 10, ...extra });
      expect(res.status(), JSON.stringify(extra)).toBe(400);
    }
    const pay = await addEntry(request, 1, { type: 'PAYMENT', amount: 10, payment_mode: 'CASH', products: [{ product_id: 10, quantity: 1 }] });
    expect(pay.status()).toBe(400);
    expect((await pay.json()).message).toMatch(/credit entries only/i);
  });

  test('an inactive product is refused with a quantity too', async ({ request }) => {
    await createCustomer(request, { name: 'A' });
    const res = await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 10, products: [{ product_id: 11, quantity: 2 }] });
    expect(res.status()).toBe(400);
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
    expect(ledger.entries.map((e) => [e.entry_date, e.running_balance])).toEqual([[TODAY, 150], ['2025-01-01', 50]]); // newest first, balance still chronological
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

  test('edits amount, date, mode and note, and the balance follows', async ({ request }) => {
    const res = await edit(request, { amount: 250, entry_date: '2026-03-12', payment_mode: 'UPI', note: 'revised' });
    expect(res.status()).toBe(200);
    expect(await res.json()).toMatchObject({ id: PAYMENT, type: 'PAYMENT', amount: 250, signed_amount: -250, payment_mode: 'UPI', note: 'revised', entry_date: '2026-03-12' });
    expect(await balance(request)).toBe(550);
  });

  test('a partial edit only changes the fields sent', async ({ request }) => {
    const res = await edit(request, { payment_mode: 'BANK' });
    expect(await res.json()).toMatchObject({ amount: 200, payment_mode: 'BANK', note: 'part', entry_date: '2026-03-10' });
    expect(await balance(request)).toBe(600);
  });

  test('an empty or null note clears it', async ({ request }) => {
    expect((await (await edit(request, { note: '' })).json()).note).toBeNull();
    await edit(request, { note: 'again' });
    expect((await (await edit(request, { note: null })).json()).note).toBeNull();
  });

  test('allows raising a payment up to exactly what was owed at that date', async ({ request }) => {
    expect((await edit(request, { amount: 300 })).status()).toBe(200);
    expect(await balance(request)).toBe(500);
  });

  test('blocks an edit that takes the balance below zero at any date, and changes nothing', async ({ request }) => {
    const res = await edit(request, { amount: 300.01 });
    expect(res.status()).toBe(400);
    expect((await res.json()).message).toMatch(/exceeds/i);
    expect(entries.find((e) => e.id === PAYMENT).signed_amount).toBe(-200);
    expect(audit('LEDGER_ENTRY_UPDATED')).toHaveLength(0);
  });

  test('blocks moving a payment before the credit it pays', async ({ request }) => {
    expect((await edit(request, { entry_date: '2025-12-01' })).status()).toBe(400);
  });

  test('rejects a future date, an empty body and bad values', async ({ request }) => {
    expect((await edit(request, { entry_date: '2999-01-01' })).status()).toBe(400);
    expect((await edit(request, {})).status()).toBe(400);
    expect((await edit(request, { payment_mode: 'CHEQUE' })).status()).toBe(400);
    expect((await edit(request, { amount: 0 })).status()).toBe(400);
    expect((await edit(request, { amount: 1.005 })).status()).toBe(400);
    expect((await edit(request, { note: 'x'.repeat(2001) })).status()).toBe(400);
  });

  test('a payment that was already reversed (old behaviour) can no longer be changed', async ({ request }) => {
    seedReversal(PAYMENT);
    expect((await edit(request, { note: 'x' })).status()).toBe(400);
    const del = await remove(request);
    expect(del.status()).toBe(400);
    expect((await del.json()).message).toMatch(/already reversed/i);
    expect(entries.find((e) => e.id === PAYMENT)).toBeTruthy();
  });

  test('a payment cannot be given products', async ({ request }) => {
    const res = await edit(request, { product_ids: [10] });
    expect(res.status()).toBe(400);
    expect((await res.json()).message).toMatch(/products apply to credits/i);
  });

  test('404 for an unknown entry or one that belongs to another customer; 400 for a deleted customer', async ({ request }) => {
    expect((await edit(request, { note: 'x' }, 99)).status()).toBe(404);
    expect((await remove(request, 99)).status()).toBe(404);
    await createCustomer(request, { name: 'Other' });
    expect((await edit(request, { note: 'x' }, PAYMENT, 2)).status()).toBe(404);
    expect((await remove(request, PAYMENT, 2)).status()).toBe(404);
    customers[0].is_active = false;
    expect((await edit(request, { note: 'x' })).status()).toBe(400);
    expect((await remove(request)).status()).toBe(400);
  });

  test('deleting a payment removes it and the balance owed goes back up', async ({ request }) => {
    const res = await remove(request);
    expect(res.status()).toBe(200);
    expect((await res.json()).message).toMatch(/deleted/i);
    expect(entries.find((e) => e.id === PAYMENT)).toBeUndefined();
    expect(await balance(request)).toBe(800);
    expect((await remove(request)).status()).toBe(404); // gone
  });

  test('edits and deletes are recorded in the audit log with the old values', async ({ request }) => {
    await edit(request, { amount: 250, payment_mode: 'UPI' });
    const [upd] = audit('LEDGER_ENTRY_UPDATED');
    expect(upd).toMatchObject({ user_id: 1, table_name: 'customer_ledger_entries', record_id: PAYMENT });
    expect(JSON.parse(upd.old_values)).toMatchObject({ customer_id: 1, amount: 200, payment_mode: 'CASH', entry_date: '2026-03-10', note: 'part' });
    expect(JSON.parse(upd.new_values)).toMatchObject({ customer_id: 1, amount: 250, payment_mode: 'UPI', entry_date: '2026-03-10' });

    await remove(request);
    const [del] = audit('LEDGER_ENTRY_DELETED');
    expect(del).toMatchObject({ user_id: 1, record_id: PAYMENT });
    expect(JSON.parse(del.old_values)).toMatchObject({ customer_id: 1, amount: 250, payment_mode: 'UPI', created_by: 1 });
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

  test('edits a credit: amount, date and note, and the balance follows', async ({ request }) => {
    const res = await edit(request, { amount: 450, entry_date: '2026-01-05', note: 'bigger order' }, CREDIT);
    expect(res.status()).toBe(200);
    expect(await res.json()).toMatchObject({ id: CREDIT, type: 'CREDIT_GIVEN', amount: 450, signed_amount: 450, entry_date: '2026-01-05', note: 'bigger order' });
    expect((await ledger(request)).balance).toBe(750);
  });

  test('edits the opening balance', async ({ request }) => {
    const res = await edit(request, { amount: 700, note: 'carried forward' }, OPENING);
    expect(await res.json()).toMatchObject({ type: 'OPENING', signed_amount: 700, note: 'carried forward' });
    expect((await ledger(request)).balance).toBe(800);
  });

  test('lowering a credit is allowed down to exactly what a later payment needs, and no further', async ({ request }) => {
    expect((await edit(request, { amount: 200 }, CREDIT)).status()).toBe(200); // 200 owed, 200 paid on 03-10
    entries.find((e) => e.id === CREDIT).signed_amount = 300; // reset
    const res = await edit(request, { amount: 199.99 }, CREDIT);
    expect(res.status()).toBe(400);
    expect((await res.json()).message).toMatch(/later payment|payment larger/i);
    expect(entries.find((e) => e.id === CREDIT).signed_amount).toBe(300);
    expect(audit('LEDGER_ENTRY_UPDATED')).toHaveLength(1); // only the allowed one
  });

  test('moving a credit to after the payment it funds is refused', async ({ request }) => {
    expect((await edit(request, { entry_date: '2026-04-01' }, CREDIT)).status()).toBe(400);
  });

  test('a credit takes products; they can be replaced and cleared', async ({ request }) => {
    expect((await (await edit(request, { product_ids: [10, 12] }, CREDIT)).json()).products.map((p) => p.name)).toEqual(['Milk 500ml', 'Curd 1kg']);
    expect((await (await edit(request, { product_ids: [12] }, CREDIT)).json()).products.map((p) => p.id)).toEqual([12]);
    expect((await (await edit(request, { product_ids: [] }, CREDIT)).json()).products).toEqual([]);
    expect((await ledger(request)).entries.find((e) => e.id === CREDIT).products).toEqual([]);
  });

  test('edits a credit\'s quantities, keeps the old ones when only the note changes, and audits old and new quantities', async ({ request }) => {
    const res = await edit(request, { products: [{ product_id: 10, quantity: 6 }, { product_id: 12, quantity: 2.5 }] }, CREDIT);
    expect(res.status()).toBe(200);
    expect((await res.json()).products).toEqual([
      { id: 10, name: 'Milk 500ml', unit: 'Packets', quantity: 6 },
      { id: 12, name: 'Curd 1kg', unit: 'Liters', quantity: 2.5 },
    ]);
    const [upd] = audit('LEDGER_ENTRY_UPDATED');
    expect(JSON.parse(upd.old_values)).toMatchObject({ products: [{ product_id: 10, quantity: null }] });
    expect(JSON.parse(upd.new_values)).toMatchObject({ products: [{ product_id: 10, quantity: 6 }, { product_id: 12, quantity: 2.5 }] });
    const note = await edit(request, { note: 'only the note' }, CREDIT);
    expect((await note.json()).products.map((p) => p.quantity)).toEqual([6, 2.5]);
  });

  test('a payment cannot be given product quantities; products and product_ids cannot be mixed', async ({ request }) => {
    const pay = await edit(request, { products: [{ product_id: 10, quantity: 1 }] }, 3);
    expect(pay.status()).toBe(400);
    expect((await pay.json()).message).toMatch(/products apply to credits/i);
    const both = await edit(request, { products: [], product_ids: [] }, CREDIT);
    expect(both.status()).toBe(400);
  });

  test('duplicate product ids collapse; an inactive or unknown product being added is refused', async ({ request }) => {
    expect((await (await edit(request, { product_ids: [12, 12] }, CREDIT)).json()).products).toHaveLength(1);
    for (const product_ids of [[11], [999], [10, 11]]) {
      const res = await edit(request, { product_ids }, CREDIT);
      expect(res.status(), JSON.stringify(product_ids)).toBe(400);
      expect((await res.json()).message).toMatch(/products are not available/i);
    }
  });

  test('a product that was switched off since still stays on the entry, so notes can be edited', async ({ request }) => {
    products.find((p) => p.id === 10).is_active = false;
    const res = await edit(request, { note: 'still fine' }, CREDIT);
    expect(res.status()).toBe(200);
    expect((await res.json()).products.map((p) => p.id)).toEqual([10]);
    expect((await edit(request, { product_ids: [10, 12] }, CREDIT)).status()).toBe(200); // 10 kept, 12 newly added (active)
    expect((await edit(request, { product_ids: [10, 11] }, CREDIT)).status()).toBe(400); // 11 is newly added but inactive
  });

  test('payment mode only applies to payments', async ({ request }) => {
    const res = await edit(request, { payment_mode: 'UPI' }, CREDIT);
    expect(res.status()).toBe(400);
    expect((await res.json()).message).toMatch(/payments only/i);
  });

  test('deleting a credit is refused while a later payment depends on it', async ({ request }) => {
    const res = await remove(request, CREDIT);
    expect(res.status()).toBe(400);
    expect((await res.json()).message).toMatch(/cannot delete/i);
    expect(entries.find((e) => e.id === CREDIT)).toBeTruthy();
    expect(audit('LEDGER_ENTRY_DELETED')).toHaveLength(0);
  });

  test('deleting a credit works once nothing later depends on it, and the balance goes down', async ({ request }) => {
    await remove(request, 3); // the payment first
    const res = await remove(request, CREDIT);
    expect(res.status()).toBe(200);
    expect(entries.find((e) => e.id === CREDIT)).toBeUndefined();
    expect((await ledger(request)).balance).toBe(500);
  });

  test('deleting the opening balance works when later entries still hold up', async ({ request }) => {
    expect((await remove(request, OPENING)).status()).toBe(200);
    expect((await ledger(request)).balance).toBe(100);
  });

  test('deleting records the type, amount and products in the audit log', async ({ request }) => {
    await remove(request, 3);
    await remove(request, CREDIT);
    const [, del] = audit('LEDGER_ENTRY_DELETED');
    expect(del).toMatchObject({ user_id: 1, record_id: CREDIT });
    expect(JSON.parse(del.old_values)).toMatchObject({ customer_id: 1, type: 'CREDIT_GIVEN', amount: 300, note: 'wedding', entry_date: '2026-01-10', product_ids: [10] });
  });

  test('editing records old and new values, including products, in the audit log', async ({ request }) => {
    await edit(request, { amount: 350, product_ids: [12] }, CREDIT);
    const [upd] = audit('LEDGER_ENTRY_UPDATED');
    expect(JSON.parse(upd.old_values)).toMatchObject({ type: 'CREDIT_GIVEN', amount: 300, product_ids: [10] });
    expect(JSON.parse(upd.new_values)).toMatchObject({ type: 'CREDIT_GIVEN', amount: 350, product_ids: [12] });
  });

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

  test('the mobile number stays mandatory — it cannot be cleared or made invalid', async ({ request }) => {
    await createCustomer(request, { name: 'A' });
    for (const data of [{ mobile: null }, { mobile: '' }, { mobile: '  ' }, {}, { mobile: '123' }, { mobile: 'abc' }]) {
      const res = await request.put('/api/customers/1', { headers: asAdmin(), data });
      expect(res.status(), JSON.stringify(data)).toBe(400);
    }
    expect(customers[0].mobile).toBe('9000000000');
  });

  test('returns 404 for an unknown customer', async ({ request }) => {
    expect((await request.put('/api/customers/9', { headers: asAdmin(), data: { mobile: '8888888888' } })).status()).toBe(404);
  });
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

  test('is refused unless the caller confirms it with allow_excess', async ({ request }) => {
    const refused = await pay(request, 1, 1500);
    expect(refused.status()).toBe(400);
    expect((await refused.json()).message).toMatch(/exceeds/i);
    expect((await pay(request, 1, 1500, { allow_excess: false })).status()).toBe(400);
    expect((await ledgerOf(request)).balance).toBe(1000);
  });

  test('is recorded when confirmed: the balance goes negative (1000 − 1500 = −500) and the ledger shows it', async ({ request }) => {
    const res = await pay(request, 1, 1500, { allow_excess: true });
    expect(res.status()).toBe(201);
    const ledger = await ledgerOf(request);
    expect(ledger.balance).toBe(-500);
    expect(ledger.entries.map((e) => e.running_balance)).toEqual([-500, 1000]); // newest first
  });

  test('a customer who owes nothing can pay in advance; without confirmation it is still refused', async ({ request }) => {
    await createCustomer(request, { name: 'Clean', mobile: '9000000002' });
    expect((await pay(request, 2, 300)).status()).toBe(400);
    expect((await pay(request, 2, 300, { allow_excess: true })).status()).toBe(201);
    expect((await ledgerOf(request, 2)).balance).toBe(-300);
  });

  test('allow_excess on a payment that is not excess changes nothing, and only a real excess is audited as one', async ({ request }) => {
    await pay(request, 1, 400, { allow_excess: true });
    await pay(request, 1, 800, { allow_excess: true }); // 1000 − 400 = 600 owed, so 200 of this is extra
    const payments = auditLogs.filter((a) => a.action === 'LEDGER_ENTRY_CREATED').map((a) => JSON.parse(a.new_values)).filter((v) => v.type === 'PAYMENT');
    expect(payments).toHaveLength(2);
    expect(payments[0]).not.toHaveProperty('excess_kept_as_advance');
    expect(payments[1].excess_kept_as_advance).toBe(true);
    expect((await ledgerOf(request)).balance).toBe(-200);
  });

  test('a backdated payment that overdraws an earlier date needs the confirmation too', async ({ request }) => {
    await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 500, entry_date: '2026-01-01' }); // owes 500 on 01-01, 1500 today
    expect((await pay(request, 1, 700, { entry_date: '2026-01-02' })).status()).toBe(400);
    expect((await pay(request, 1, 700, { entry_date: '2026-01-02', allow_excess: true })).status()).toBe(201);
    expect((await ledgerOf(request)).balance).toBe(800);
  });

  test('a customer holding an advance can still take goods on credit: it is used up first, no confirmation needed', async ({ request }) => {
    await pay(request, 1, 1300, { allow_excess: true }); // owed 1000 → advance 300
    const credit = await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 200 });
    expect(credit.status()).toBe(201);
    expect((await ledgerOf(request)).balance).toBe(-100); // 300 advance − 200 of goods
    expect((await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 500 })).status()).toBe(201);
    const body = await ledgerOf(request);
    expect(body.balance).toBe(400); // advance used up, now owes again
    expect(body.entries.map((e) => e.running_balance)).toEqual([400, -100, -300, 1000]); // newest first
  });

  test('every further payment on a customer who already holds an advance is excess again and needs the confirmation', async ({ request }) => {
    await pay(request, 1, 1300, { allow_excess: true }); // advance 300
    expect((await pay(request, 1, 100)).status()).toBe(400);
    expect((await pay(request, 1, 100, { allow_excess: true })).status()).toBe(201);
    expect((await ledgerOf(request)).balance).toBe(-400);
  });

  test('allow_excess is for payments only and must be a boolean', async ({ request }) => {
    const credit = await addEntry(request, 1, { type: 'CREDIT_GIVEN', amount: 5, allow_excess: true });
    expect(credit.status()).toBe(400);
    expect((await credit.json()).message).toMatch(/payments only/i);
    expect((await pay(request, 1, 5, { allow_excess: 'yes' })).status()).toBe(400);
  });

  test('the list shows negative balances, filters by status and keeps outstanding to what is owed', async ({ request }) => {
    await createCustomer(request, { name: 'Advance', mobile: '9000000003' });
    await createCustomer(request, { name: 'Settled', mobile: '9000000004' });
    await addEntry(request, 2, { type: 'CREDIT_GIVEN', amount: 200 });
    await pay(request, 2, 500, { allow_excess: true }); // −300
    await addEntry(request, 3, { type: 'CREDIT_GIVEN', amount: 50 });
    await pay(request, 3, 50); // 0

    const all = await list(request);
    expect(Object.fromEntries(all.customers.map((c) => [c.name, c.balance]))).toEqual({ Owes: 1000, Advance: -300, Settled: 0 });
    expect(all).toMatchObject({ total_outstanding: 1000, total_advance: 300, pending_count: 1, advance_count: 1 }); // 1000 is not reduced by the 300 advance

    expect((await list(request, '?status=pending')).customers.map((c) => c.name)).toEqual(['Owes']);
    expect((await list(request, '?status=advance')).customers.map((c) => [c.name, c.balance])).toEqual([['Advance', -300]]);
    expect((await list(request, '?status=cleared')).customers.map((c) => c.name)).toEqual(['Settled']); // an advance is not "cleared"
    const advance = await list(request, '?status=advance');
    expect(advance.pagination.total).toBe(1);
    expect(advance.total_outstanding).toBe(1000); // totals ignore the filter
  });

  test('a customer holding an advance cannot be deleted, and the reason says so', async ({ request }) => {
    await pay(request, 1, 1300, { allow_excess: true });
    const res = await request.delete('/api/customers/1', { headers: asAdmin() });
    expect(res.status()).toBe(400);
    expect((await res.json()).message).toMatch(/advance of ₹300\.00/);
    expect(customers[0].is_active).toBe(true);
  });

  test.describe('editing and deleting entries on a ledger that holds an advance', () => {
    // entry 1: credit 1000, entry 2: payment 1500 → −500
    test.beforeEach(async ({ request }) => { await pay(request, 1, 1500, { allow_excess: true }); });

    test('raising a payment beyond what is owed needs allow_excess; lowering it never does', async ({ request }) => {
      expect((await edit(request, 2, { amount: 1800 })).status()).toBe(400);
      expect((await edit(request, 2, { amount: 1800, allow_excess: true })).status()).toBe(200);
      expect((await ledgerOf(request)).balance).toBe(-800);
      expect((await edit(request, 2, { amount: 1200 })).status()).toBe(200); // less excess: fine
      expect((await ledgerOf(request)).balance).toBe(-200);
      expect((await edit(request, 2, { amount: 600 })).status()).toBe(200); // back to owing
      expect((await ledgerOf(request)).balance).toBe(400);
    });

    test('changes that do not make the ledger more negative are fine (note, mode, same amount)', async ({ request }) => {
      expect((await edit(request, 2, { note: 'advance for next week' })).status()).toBe(200);
      expect((await edit(request, 2, { payment_mode: 'UPI', amount: 1500 })).status()).toBe(200);
      expect((await ledgerOf(request)).balance).toBe(-500);
    });

    test('moving the payment to before the credit it overpaid is refused: the ledger would sit at −1500 until then', async ({ request }) => {
      expect((await edit(request, 2, { entry_date: '2026-01-05' })).status()).toBe(400);
      expect((await edit(request, 2, { entry_date: '2026-01-05', allow_excess: true })).status()).toBe(200); // confirmed, so allowed
    });

    test('deleting the advance payment works; deleting the credit that it overpaid is refused', async ({ request }) => {
      const refused = await remove(request, 1); // would leave the payment fully excess: −1500, worse than −500
      expect(refused.status()).toBe(400);
      expect((await refused.json()).message).toMatch(/later payment/i);
      expect((await remove(request, 2)).status()).toBe(200);
      expect((await ledgerOf(request)).balance).toBe(1000);
    });

    test('lowering a credit so the advance grows is refused, raising it is fine', async ({ request }) => {
      expect((await edit(request, 1, { amount: 800 })).status()).toBe(400); // −500 → −700
      expect((await edit(request, 1, { amount: 1400 })).status()).toBe(200); // −500 → −100
      expect((await ledgerOf(request)).balance).toBe(-100);
    });

    test('allow_excess is for payment edits only, and on its own is not an edit', async ({ request }) => {
      const credit = await edit(request, 1, { amount: 900, allow_excess: true });
      expect(credit.status()).toBe(400);
      expect((await credit.json()).message).toMatch(/payments only/i);
      const alone = await edit(request, 2, { allow_excess: true });
      expect(alone.status()).toBe(400);
      expect((await alone.json()).message).toMatch(/nothing to update/i);
    });
  });

  test('the daily summary shows an advance as a negative balance but outstanding counts only what is owed', async ({ request }) => {
    // Customer 1's credit is dated today, so on 15 Oct it owes nothing and has no activity.
    await createCustomer(request, { name: 'Early', mobile: '9000000005' });
    await createCustomer(request, { name: 'Owing', mobile: '9000000006' });
    await addEntry(request, 2, { type: 'CREDIT_GIVEN', amount: 100, entry_date: '2026-10-15' });
    await pay(request, 2, 400, { entry_date: '2026-10-15', allow_excess: true }); // −300 at the end of the day
    await addEntry(request, 3, { type: 'CREDIT_GIVEN', amount: 900, entry_date: '2026-10-01' });
    await pay(request, 3, 150, { entry_date: '2026-10-15' }); // 900 − 150 = 750
    const body = await (await request.get('/api/customers/daily-summary?date=2026-10-15', { headers: asAdmin() })).json();
    expect(body.rows.map((r) => [r.name, r.balance_owed])).toEqual([['Early', -300], ['Owing', 750]]);
    expect(body.totals).toMatchObject({ balance_owed: 750, advance_held: 300 }); // 750, not 450
    expect(body).toMatchObject({ total_outstanding: 750, total_advance: 300 });
  });
});

// ─── Duplicate customer names ─────────────────────────────────────────────────

test.describe('POST /api/customers — duplicate names', () => {
  test('extra spaces inside a name do not get past the duplicate check, and the stored name is tidied', async ({ request }) => {
    await createCustomer(request, { name: 'Ravi Kumar' });
    for (const name of ['Ravi  Kumar', '  ravi   KUMAR ', 'Ravi\tKumar']) {
      const res = await postCustomer(request, { name, mobile: '9111111111' });
      expect(res.status(), name).toBe(400);
      expect((await res.json()).message).toMatch(/already exists/i);
    }
    const created = await postCustomer(request, { name: 'Sita   Devi', mobile: '9222222222' });
    expect((await created.json()).name).toBe('Sita Devi');
  });

  test('a deleted customer does not block the name, but restoring is refused while an active one holds it', async ({ request }) => {
    await createCustomer(request, { name: 'Old Name' });
    expect((await request.delete('/api/customers/1', { headers: asAdmin() })).status()).toBe(200);
    expect((await postCustomer(request, { name: 'Old Name', mobile: '9333333333' })).status()).toBe(201);
    expect((await request.patch('/api/customers/1/restore', { headers: asAdmin() })).status()).toBe(400);
  });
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

  test('lists customers by display order, not alphabetically', async ({ request }) => {
    seed();
    customers[0].display_order = 9;
    expect(await listNames(request)).toEqual(['Bala', 'Chitra', 'Dev', 'Asha']);
  });

  test('a new customer joins the end of the list', async ({ request }) => {
    seed();
    const res = await postCustomer(request, { name: 'Zed', mobile: '9876543299' });
    expect(res.status()).toBe(201);
    expect(customers.find((c) => c.name === 'Zed').display_order).toBe(5);
    expect((await listNames(request)).at(-1)).toBe('Zed');
  });

  test('reorders the given customers and audits it', async ({ request }) => {
    seed();
    const res = await reorder(request, { customerIds: [3, 1, 2, 4] });
    expect(res.status()).toBe(200);
    expect(await listNames(request)).toEqual(['Chitra', 'Asha', 'Bala', 'Dev']);
    expect(auditLogs.some((l) => l.action === 'CUSTOMER_REORDERED' && JSON.parse(l.new_values).affected_count === 4)).toBe(true);
  });

  test('a subset swaps among its own positions; customers left out keep theirs', async ({ request }) => {
    seed();
    expect((await reorder(request, { customerIds: [4, 2] })).status()).toBe(200);
    expect(await listNames(request)).toEqual(['Asha', 'Dev', 'Chitra', 'Bala']);
  });

  test('404 when a customer does not exist, and nothing is changed', async ({ request }) => {
    seed();
    const res = await reorder(request, { customerIds: [2, 99] });
    expect(res.status()).toBe(404);
    expect(await listNames(request)).toEqual(['Asha', 'Bala', 'Chitra', 'Dev']);
  });

  test('400 for an empty, duplicated or malformed list', async ({ request }) => {
    for (const body of [{ customerIds: [] }, { customerIds: [1, 1] }, { customerIds: ['a'] }, { customerIds: [0] }, {}, { customerIds: [1], extra: 1 }]) {
      expect((await reorder(request, body)).status(), JSON.stringify(body)).toBe(400);
    }
  });

  test('the whole list can be sent at once: 2000 ids pass validation (404, ids unknown), 2001 is refused', async ({ request }) => {
    seed();
    const ids = (n) => Array.from({ length: n }, (_, i) => i + 1);
    expect((await reorder(request, { customerIds: ids(2000) })).status()).toBe(404); // valid shape, but those customers do not exist
    expect((await reorder(request, { customerIds: ids(2001) })).status()).toBe(400);
  });

  test('admin only', async ({ request }) => {
    seed();
    expect((await request.patch('/api/customers/reorder', { data: { customerIds: [1] } })).status()).toBe(403);
    expect((await reorder(request, { customerIds: [1] }, { Authorization: `Bearer ${makeSalespersonToken()}` })).status()).toBe(403);
  });
});
