'use strict';

/**
 * Sales-credit API Tests
 * Suite: salesperson customer credit (/api/sales-credit)
 *
 * What the live suite cannot do without waiting or failing on purpose: a database failure while the role is
 * re-checked, the 60-second duplicate window (an old identical entry is fine) and the 20-a-minute per-user
 * rate limit. Endpoint behaviour lives in automation-api (sales-credit*.spec.ts).
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');

const { test, ctx, makeToken } = setupSuite();

// Each test gets its own salesperson id: the per-user rate limiter keeps counting across tests in this suite.
let nextUserId = 100;
let currentUserId;
const asSales = () => ({ Authorization: `Bearer ${makeToken(currentUserId)}` });
const dbDate = (d) => new Date(`${d}T00:00:00.000Z`);

let customers;
let entries;
let auditLogs;
let userRow;
let shiftLocks;
let dayLocks;

test.beforeEach(() => {
  currentUserId = nextUserId++;
  const m = ctx.mockPrisma;
  customers = [
    { id: 1, name: 'Ramesh', mobile: '9000000001', is_active: true, created_by: 1, display_order: 1 },
    { id: 2, name: 'Suresh', mobile: '9000000002', is_active: true, created_by: 1, display_order: 2 },
    { id: 3, name: 'Gone', mobile: '9000000003', is_active: false, created_by: 1, display_order: 3 },
  ];
  entries = [
    { id: 1, customer_id: 1, type: 'CREDIT_GIVEN', signed_amount: 500, payment_mode: null, note: null, entry_date: dbDate('2026-01-01'), reverses_entry_id: null, created_by: 1, created_at: new Date('2026-01-01T10:00:00Z'), products: [], creator: { username: 'admin' } },
  ];
  auditLogs = [];
  userRow = { role: 'salesperson', is_active: true, shift_id: 2 };
  shiftLocks = [];
  dayLocks = [];

  m.user.findUnique.mockImplementation(async () => userRow);
  m.$queryRaw.mockResolvedValue([]);
  m.$transaction.mockImplementation(async (cb) => cb(m));
  m.auditLog.create.mockImplementation(async ({ data }) => { auditLogs.push(data); return {}; });
  m.product.findMany.mockResolvedValue([]);
  m.shiftLock.findUnique.mockImplementation(async ({ where }) =>
    shiftLocks.find((l) => l.shift_id === where.date_shift_id.shift_id && l.date.getTime() === where.date_shift_id.date.getTime()) || null);
  m.inventoryLock.findUnique.mockImplementation(async ({ where }) => dayLocks.find((l) => l.date.getTime() === where.date.getTime()) || null);

  m.customer.count.mockImplementation(async ({ where }) => customers.filter((c) => c.is_active === where.is_active && (!where.name || c.name.toLowerCase().includes(where.name.contains.toLowerCase()))).length);
  m.customer.findMany.mockImplementation(async ({ where, orderBy }) => {
    expect(orderBy).toEqual([{ display_order: 'asc' }, { name: 'asc' }]); // the order an admin set, then name
    return customers.filter((c) => c.is_active === where.is_active && (!where.name || c.name.toLowerCase().includes(where.name.contains.toLowerCase())))
      .sort((a, b) => a.display_order - b.display_order || a.name.localeCompare(b.name))
      .map(({ id, name, mobile }) => ({ id, name, mobile }));
  });
  m.customer.findUnique.mockImplementation(async ({ where }) => customers.find((c) => c.id === where.id) || null);
  m.customerLedgerEntry.groupBy.mockImplementation(async ({ where }) => {
    const sums = {};
    entries.filter((e) => where.customer_id.in.includes(e.customer_id)).forEach((e) => { sums[e.customer_id] = (sums[e.customer_id] || 0) + Number(e.signed_amount); });
    return Object.entries(sums).map(([cid, sum]) => ({ customer_id: Number(cid), _sum: { signed_amount: sum } }));
  });
  m.customerLedgerEntry.findMany.mockImplementation(async ({ where }) => entries.filter((e) => e.customer_id === where.customer_id));
  m.customerLedgerEntry.create.mockImplementation(async ({ data }) => {
    const e = { id: entries.length + 1, created_at: new Date(), payment_mode: null, note: null, reverses_entry_id: null, ...data, products: [], creator: { username: 'priya' } };
    entries.push(e);
    return e;
  });
});

const post = (request, id, body, headers = asSales()) =>
  request.post(`/api/sales-credit/customers/${id}/entries`, { headers, data: body });

test.describe('role guard', () => {
  test('a database failure while checking the role surfaces as an error, not access', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockRejectedValue(new Error('db down'));
    expect((await request.get('/api/sales-credit/customers', { headers: asSales() })).status()).toBe(500);
  });
});

test.describe('POST /api/sales-credit/customers/:id/entries', () => {
  test('an identical entry from long ago is not a duplicate', async ({ request }) => {
    entries.push({ id: 9, customer_id: 2, type: 'CREDIT_GIVEN', signed_amount: 40, entry_date: dbDate('2026-01-02'), created_by: currentUserId, created_at: new Date(Date.now() - 5 * 60 * 1000), products: [] });
    expect((await post(request, 2, { type: 'CREDIT_GIVEN', amount: 40 })).status()).toBe(201);
  });
});

test.describe('rate limit', () => {
  test('entries are limited per salesperson (20 a minute), not per IP', async ({ request }) => {
    for (let i = 1; i <= 20; i++) {
      expect((await post(request, 2, { type: 'CREDIT_GIVEN', amount: i })).status(), `entry ${i}`).toBe(201);
    }
    const blocked = await post(request, 2, { type: 'CREDIT_GIVEN', amount: 99 });
    expect(blocked.status()).toBe(429);
    expect((await blocked.json()).message).toMatch(/too many entries/i);
    // another salesperson on the same IP is unaffected
    currentUserId = nextUserId++;
    expect((await post(request, 2, { type: 'CREDIT_GIVEN', amount: 1 })).status()).toBe(201);
  });
});

test.describe('GET /api/sales-credit/report', () => {
  const entry = (id, type, amount, date, createdBy, extra = {}) => ({
    id, customer_id: 1, type, signed_amount: type === 'PAYMENT' ? -amount : amount, payment_mode: type === 'PAYMENT' ? 'CASH' : null, note: null,
    entry_date: dbDate(date), reverses_entry_id: null, created_by: createdBy, created_at: new Date(`${date}T10:00:00Z`), products: [],
    creator: { username: 'priya' }, customer: { id: 1, name: 'Ramesh', mobile: '9000000001' }, ...extra,
  });
  let seenWhere;
  const report = async (request, qs = '') => request.get(`/api/sales-credit/report${qs}`, { headers: asSales() });

  test.beforeEach(() => {
    const m = ctx.mockPrisma;
    seenWhere = null;
    const all = () => [
      entry(1, 'CREDIT_GIVEN', 300, '2026-01-02', currentUserId),
      entry(2, 'PAYMENT', 120, '2026-01-05', currentUserId),
      entry(3, 'CREDIT_GIVEN', 50, '2026-01-06', currentUserId),
    ];
    m.customerLedgerEntry.findMany.mockImplementation(async ({ where }) => {
      if (where.reverses_entry_id) return [{ reverses_entry_id: 3 }]; // an old reversal cancelled entry 3
      seenWhere = where;
      return all();
    });
  });

  test('is limited to the caller\'s own entries, whatever the query says', async ({ request }) => {
    const res = await report(request, '?from=2026-01-01&to=2026-01-31&created_by=1');
    expect(res.status()).toBe(200);
    expect(seenWhere.created_by).toBe(currentUserId); // the query string cannot widen it to someone else
    expect(seenWhere.entry_date).toEqual({ gte: dbDate('2026-01-01'), lte: dbDate('2026-01-31') });
    expect(seenWhere.type).toEqual({ in: ['CREDIT_GIVEN', 'PAYMENT'] });
  });

  test('totals credit given and recovered, leaving out entries an old reversal cancelled', async ({ request }) => {
    const body = await (await report(request, '?from=2026-01-01&to=2026-01-31')).json();
    expect(body.totals).toEqual({ credit_given: 300, recovered: 120, entries: 2 });
    expect(body.rows.map((r) => [r.id, r.type, r.amount, r.customer_name])).toEqual([[1, 'CREDIT_GIVEN', 300, 'Ramesh'], [2, 'PAYMENT', 120, 'Ramesh']]);
    expect(body.filter_options).toBeUndefined(); // no "added by" list: it is always them
  });

  test('pages the rows but totals the whole range', async ({ request }) => {
    const body = await (await report(request, '?from=2026-01-01&to=2026-01-31&limit=1&page=2')).json();
    expect(body.rows.map((r) => r.id)).toEqual([2]);
    expect(body.pagination.total).toBe(2);
    expect(body.totals.entries).toBe(2);
  });

  test('defaults to today and rejects a bad, reversed or future range', async ({ request }) => {
    expect((await report(request)).status()).toBe(200);
    expect((await report(request, '?from=2026-02-01&to=2026-01-01')).status()).toBe(400);
    expect((await report(request, '?from=01-02-2026')).status()).toBe(400);
    expect((await report(request, '?to=2999-01-01')).status()).toBe(400);
  });

  test('an empty range returns zero totals without asking for reversals', async ({ request }) => {
    ctx.mockPrisma.customerLedgerEntry.findMany.mockResolvedValue([]);
    const body = await (await report(request)).json();
    expect(body.totals).toEqual({ credit_given: 0, recovered: 0, entries: 0 });
    expect(body.rows).toEqual([]);
  });
});
