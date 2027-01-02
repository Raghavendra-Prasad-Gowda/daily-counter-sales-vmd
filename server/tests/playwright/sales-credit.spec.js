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

test.describe('POST bulk entries', () => {
  const bulk = (request, data, url = '/api/sales-credit/entries/bulk', headers = asSales()) => request.post(url, { headers, data });
  const credit = (...rows) => ({ type: 'CREDIT_GIVEN', entries: rows.map(([customer_id, amount]) => ({ customer_id, amount })) });
  const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

  test('saves every row in the order sent, locking customers in id order, each one audited', async ({ request }) => {
    const locked = [];
    ctx.mockPrisma.customer.findUnique.mockImplementation(async ({ where }) => { locked.push(where.id); return customers.find((c) => c.id === where.id); });
    let transactions = 0;
    ctx.mockPrisma.$transaction.mockImplementation(async (cb) => { transactions += 1; return cb(ctx.mockPrisma); });
    const res = await bulk(request, credit([2, 40], [1, 25.5]));
    expect(res.status()).toBe(201);
    const { entries: saved } = await res.json();
    expect(saved.map((e) => [e.customer_id, e.amount, e.entry_date])).toEqual([[2, 40, today()], [1, 25.5, today()]]);
    expect(locked).toEqual([1, 2]);
    expect(auditLogs.map((a) => a.action)).toEqual(['LEDGER_ENTRY_CREATED', 'LEDGER_ENTRY_CREATED']);
    expect(transactions).toBe(1);
  });

  test('a recovery keeps the excess as advance only when the row allows it', async ({ request }) => {
    const row = { customer_id: 1, amount: 600, payment_mode: 'CASH' };
    const refused = await bulk(request, { type: 'PAYMENT', entries: [row] });
    expect(refused.status()).toBe(400);
    expect(await refused.json()).toEqual({ message: 'Payment exceeds the amount owed by this customer', customer_id: 1 });
    expect((await bulk(request, { type: 'PAYMENT', entries: [{ ...row, allow_excess: true }] })).status()).toBe(201);
  });

  test('a refused row fails the batch and names the customer', async ({ request }) => {
    const res = await bulk(request, credit([1, 10], [3, 10]));
    expect(res.status()).toBe(400);
    expect(await res.json()).toEqual({ message: 'Customer is deleted. Restore the customer first.', customer_id: 3 });
  });

  test('a row repeated within five minutes is refused; an older one is not', async ({ request }) => {
    const old = (minutes) => ({ id: 9, customer_id: 2, type: 'CREDIT_GIVEN', signed_amount: 40, entry_date: dbDate('2026-01-02'), created_by: currentUserId, created_at: new Date(Date.now() - minutes * 60 * 1000), products: [] });
    entries.push(old(4));
    const res = await bulk(request, credit([2, 40]));
    expect(res.status()).toBe(409);
    expect((await res.json()).customer_id).toBe(2);
    entries[entries.length - 1] = old(6);
    expect((await bulk(request, credit([2, 40]))).status()).toBe(201);
  });

  test('a locked date and a future date are refused', async ({ request }) => {
    const future = await bulk(request, { ...credit([1, 5]), entry_date: '2999-01-01' });
    expect(future.status()).toBe(400);
    dayLocks.push({ date: dbDate(today()), is_locked: true, locked_by: 1, updated_at: new Date() });
    expect((await bulk(request, credit([1, 5]))).status()).toBe(403);
    expect(entries).toHaveLength(1); // only the seeded one
  });

  test('a database failure inside the batch is a 500 that names nobody', async ({ request }) => {
    ctx.mockPrisma.customerLedgerEntry.create.mockRejectedValue(new Error('db down'));
    const res = await bulk(request, credit([1, 5]));
    expect(res.status()).toBe(500);
    expect((await res.json()).customer_id).toBeUndefined();
  });

  test('the body is validated before anything is written', async ({ request }) => {
    const pay = { customer_id: 1, amount: 5, payment_mode: 'CASH' };
    const bad = [
      { type: 'CREDIT_GIVEN', entries: [] },
      { type: 'CREDIT_GIVEN', entries: Array.from({ length: 51 }, (_, i) => ({ customer_id: i + 1, amount: 1 })) },
      credit([1, 5], [1, 6]),
      credit([1, 0]),
      { type: 'PAYMENT', entries: [{ customer_id: 1, amount: 5 }] },
      { type: 'PAYMENT', entries: [{ ...pay, products: [{ product_id: 1 }] }] },
      { type: 'CREDIT_GIVEN', entries: [pay] },
      { type: 'CREDIT_GIVEN', entries: [{ customer_id: 1, amount: 5, allow_excess: true }] },
      { ...credit([1, 5]), created_by: 1 },
    ];
    ctx.mockPrisma.$transaction.mockImplementation(async () => { throw new Error('nothing may be written'); });
    for (const data of bad) expect((await bulk(request, data)).status()).toBe(400);
  });

  test('an admin saves a batch under the admin route', async ({ request }) => {
    userRow = { role: 'admin', is_active: true };
    const headers = { Authorization: `Bearer ${makeToken(1, 'admin')}` };
    const res = await bulk(request, { ...credit([1, 5]), entry_date: '2026-01-02' }, '/api/customers/entries/bulk', headers);
    expect(res.status()).toBe(201);
    expect(auditLogs.map((a) => a.action)).toEqual(['LEDGER_ENTRY_CREATED']);
    expect((await bulk(request, { ...credit([1, 5]), entry_date: '2999-01-01' }, '/api/customers/entries/bulk', headers)).status()).toBe(400);
    expect((await bulk(request, {}, '/api/customers/entries/bulk', headers)).status()).toBe(400);
  });
});

// The India date and lock states cannot be chosen at will on a shared database.
test.describe('editing and deleting own entries', () => {
  const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const PAST = '2026-01-02';
  const url = (entryId) => `/api/sales-credit/customers/2/entries/${entryId}`;
  const own = (date, extra = {}) => ({
    id: 20, customer_id: 2, type: 'CREDIT_GIVEN', signed_amount: 40, payment_mode: null, note: null, entry_date: dbDate(date),
    reverses_entry_id: null, created_by: currentUserId, created_at: new Date(), products: [], creator: { username: 'priya' }, ...extra,
  });
  const put = (request, data = { amount: 25 }, id = 20) => request.put(url(id), { headers: asSales(), data });
  const del = (request, id = 20) => request.delete(url(id), { headers: asSales() });
  const canEdit = async (request) => {
    const res = await request.get('/api/sales-credit/customers/2/ledger', { headers: asSales() });
    return (await res.json()).entries.map((e) => e.can_edit);
  };

  test.beforeEach(() => {
    const m = ctx.mockPrisma;
    m.shift.findMany.mockResolvedValue([{ id: 2 }]);
    m.shiftLock.findMany.mockImplementation(async ({ where }) => shiftLocks.filter((l) => l.date.getTime() === where.date.getTime()));
    m.shiftLock.upsert.mockImplementation(async ({ create }) => { shiftLocks.push({ updated_at: new Date(), ...create }); return create; });
    m.inventoryLock.upsert.mockImplementation(async ({ create }) => { dayLocks.push({ updated_at: new Date(), ...create }); return create; });
    m.dailyInventory.groupBy.mockResolvedValue([]);
    m.product.findMany.mockResolvedValue([]);
    m.customerLedgerEntry.findUnique.mockImplementation(async ({ where }) => entries.find((e) => e.id === where.id) || null);
    m.customerLedgerEntry.findFirst.mockResolvedValue(null);
    m.customerLedgerEntry.update.mockImplementation(async ({ where, data }) => Object.assign(entries.find((e) => e.id === where.id), data));
    m.customerLedgerEntry.delete.mockImplementation(async ({ where }) => { entries = entries.filter((e) => e.id !== where.id); return {}; });
  });

  test("today's own entry can be edited and deleted, and both are audited", async ({ request }) => {
    entries.push(own(today()));
    expect(await canEdit(request)).toEqual([true]);
    const res = await put(request);
    expect(res.status()).toBe(200);
    expect((await res.json()).amount).toBe(25);
    expect((await del(request)).status()).toBe(200);
    expect(entries.some((e) => e.id === 20)).toBe(false);
    expect(auditLogs.map((a) => a.action)).toEqual(['LEDGER_ENTRY_UPDATED', 'LEDGER_ENTRY_DELETED']);
  });

  test("another user's entry is refused", async ({ request }) => {
    entries.push(own(today(), { created_by: 1 }));
    expect(await canEdit(request)).toEqual([false]);
    expect((await put(request)).status()).toBe(403);
    expect((await del(request)).status()).toBe(403);
  });

  test('a finalized shift or a locked day closes it', async ({ request }) => {
    entries.push(own(today()));
    shiftLocks.push({ shift_id: 2, date: dbDate(today()), credit_locked: true, updated_at: new Date() });
    expect(await canEdit(request)).toEqual([false]);
    expect((await put(request)).status()).toBe(403);
    shiftLocks.length = 0;
    dayLocks.push({ date: dbDate(today()), is_locked: true, locked_by: 1 });
    expect((await del(request)).status()).toBe(403);
    expect(entries.some((e) => e.id === 20)).toBe(true);
  });

  const manualDay = (extra = {}) => ({ date: dbDate(PAST), is_locked: false, locked_by: 1, updated_at: new Date(), ...extra });

  test('a past date is closed until an admin unlocks it, and the day lock still wins', async ({ request }) => {
    entries.push(own(PAST));
    expect(await canEdit(request)).toEqual([false]);
    expect((await put(request)).status()).toBe(403); // the first write closes the day and every shift
    expect(dayLocks[0].is_locked).toBe(true);
    expect(shiftLocks[0]).toMatchObject({ is_locked: true, credit_locked: true });

    Object.assign(shiftLocks[0], { credit_locked: false, updated_at: new Date() }); // shift credit released
    expect((await put(request)).status()).toBe(403);
    Object.assign(dayLocks[0], manualDay()); // and the day
    expect(await canEdit(request)).toEqual([true]);
    expect((await put(request)).status()).toBe(200);
  });

  test('an unlock from before the last 1 AM no longer counts', async ({ request }) => {
    entries.push(own(PAST));
    dayLocks.push(manualDay({ updated_at: new Date('2026-01-03T00:00:00Z') }));
    expect(await canEdit(request)).toEqual([false]);
  });

  test('a past day just unlocked by hand is open', async ({ request }) => {
    entries.push(own(PAST));
    dayLocks.push(manualDay());
    expect((await del(request)).status()).toBe(200);
  });

  test('moving the date needs the new date open too', async ({ request }) => {
    entries.push(own(today()));
    const refused = await put(request, { entry_date: PAST });
    expect(refused.status()).toBe(403);
    expect((await refused.json()).message).toContain(`Cannot move this entry to ${PAST}`);
    // The refusal auto-locked the past date; replace that with an admin's unlock.
    shiftLocks = [{ date: dbDate(PAST), shift_id: 2, is_locked: false, credit_locked: false, updated_at: new Date() }];
    dayLocks = [manualDay()];
    expect((await put(request, { entry_date: PAST })).status()).toBe(200);
    expect(entries.find((e) => e.id === 20).entry_date).toEqual(dbDate(PAST));
  });

  test('an entry on a closed date cannot be moved to an open one', async ({ request }) => {
    entries.push(own(PAST));
    expect((await put(request, { entry_date: today() })).status()).toBe(403);
  });

  test('a future date and an empty edit are refused', async ({ request }) => {
    entries.push(own(today()));
    expect((await put(request, { entry_date: '2999-01-01' })).status()).toBe(400);
    expect((await put(request, {})).status()).toBe(400);
    expect((await put(request, { amount: 5 }, 999)).status()).toBe(404);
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

test.describe('GET /api/sales-credit/daily-summary outstanding', () => {
  const sums = (pairs) => pairs.map(([customer_id, signed_amount]) => ({ customer_id, _sum: { signed_amount } }));

  test('is the caller\'s own unpaid credit, capped at what each customer really owes, with no advance', async ({ request }) => {
    const m = ctx.mockPrisma;
    m.customerLedgerEntry.findMany.mockResolvedValue([]);
    m.customerLedgerEntry.groupBy.mockImplementation(async ({ where }) => (where.created_by
      // own net: 300 still owed; 500 mostly collected by someone else; only collections (negative)
      ? sums([[1, 300], [2, 500], [3, -80]])
      : sums([[1, 1000], [2, 120], [3, 900], [4, -70]])));
    const body = await (await request.get('/api/sales-credit/daily-summary', { headers: asSales() })).json();
    expect(body.total_outstanding).toBe(420); // 300 + min(500, 120) + 0
    expect(body.total_advance).toBe(0);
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
