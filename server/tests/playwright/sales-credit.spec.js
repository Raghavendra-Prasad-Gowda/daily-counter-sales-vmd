'use strict';

/**
 * Sales-credit API Tests
 * Suite: salesperson customer credit (/api/sales-credit)
 *
 * A salesperson can list customers (id, name, balance), read a ledger and CREATE credit / payment entries —
 * nothing else. Entries are always dated today, a payment can never exceed what is owed, and an
 * identical entry repeated within a minute is refused.
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');

const { test, ctx, makeAdminToken, makeToken } = setupSuite();

const TODAY = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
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

test.describe('GET /api/sales-credit/customers', () => {


});

test.describe('GET /api/sales-credit/customers/:id/ledger', () => {


});

test.describe('GET /api/sales-credit/daily-summary', () => {
  const DAY = '2026-10-15';
  const summary = async (request, qs = '', headers = asSales()) => request.get(`/api/sales-credit/daily-summary${qs}`, { headers });

  test.beforeEach(() => {
    const m = ctx.mockPrisma;
    const e = (id, customer_id, type, amt, d, extra = {}) => ({
      id, customer_id, type, signed_amount: type === 'PAYMENT' ? -amt : amt, payment_mode: type === 'PAYMENT' ? 'UPI' : null, note: null,
      entry_date: dbDate(d), reverses_entry_id: null, created_by: currentUserId, created_at: new Date(), products: [], creator: { username: 'admin' }, ...extra,
    });
    entries = [
      e(1, 1, 'CREDIT_GIVEN', 500, '2026-10-10'),
      e(2, 1, 'CREDIT_GIVEN', 300, DAY),
      e(3, 1, 'PAYMENT', 200, DAY),
      e(4, 1, 'CREDIT_GIVEN', 50, '2026-10-16'), // after the day
      e(5, 3, 'CREDIT_GIVEN', 90, DAY), // deleted customer
      e(6, 2, 'PAYMENT', 40, DAY),
      e(7, 2, 'CREDIT_GIVEN', 70, DAY, { created_by: 1 }), // another user's entry: never in this salesperson's summary
    ];
    const day = (d) => d.getTime();
    m.customerLedgerEntry.findMany.mockImplementation(async ({ where }) => {
      if (where.reverses_entry_id) return [];
      return entries.filter((x) => day(x.entry_date) === day(where.entry_date) && where.type.in.includes(x.type)
        && (where.created_by === undefined || x.created_by === where.created_by)
        && (!where.customer || customers.find((c) => c.id === x.customer_id).is_active === where.customer.is_active));
    });
    m.customer.findMany.mockImplementation(async ({ where }) => customers.filter((c) => where.id.in.includes(c.id)).map(({ id, name, mobile, display_order }) => ({ id, name, mobile, display_order })));
    m.customerLedgerEntry.groupBy.mockImplementation(async ({ where }) => {
      const sums = {};
      entries.filter((x) => day(x.entry_date) <= where.entry_date.lte.getTime()
        && (where.customer_id ? where.customer_id.in.includes(x.customer_id) : customers.find((c) => c.id === x.customer_id).is_active))
        .forEach((x) => { sums[x.customer_id] = (sums[x.customer_id] || 0) + Number(x.signed_amount); });
      return Object.entries(sums).map(([cid, sum]) => ({ customer_id: Number(cid), _sum: { signed_amount: sum } }));
    });
  });






});

test.describe('POST /api/sales-credit/customers/:id/entries', () => {














  test('an identical entry from long ago is not a duplicate', async ({ request }) => {
    entries.push({ id: 9, customer_id: 2, type: 'CREDIT_GIVEN', signed_amount: 40, entry_date: dbDate('2026-01-02'), created_by: currentUserId, created_at: new Date(Date.now() - 5 * 60 * 1000), products: [] });
    expect((await post(request, 2, { type: 'CREDIT_GIVEN', amount: 40 })).status()).toBe(201);
  });
});

test.describe('locks', () => {
  const body = { type: 'PAYMENT', amount: 100, payment_mode: 'CASH' };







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
