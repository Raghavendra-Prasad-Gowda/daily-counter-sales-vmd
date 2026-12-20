'use strict';

/**
 * Aggregated customer credit: GET /api/customers/daily-summary/by-salesperson
 *
 * Legacy data only: an entry cancelled by an old REVERSAL row (which the API can no longer create) must not
 * count in the split. Columns, order and totals are live tests (automation-api customers-rules / sales-credit).
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');

const { test, ctx, makeAdminToken } = setupSuite();

const URL = '/api/customers/daily-summary/by-salesperson';
const DAY = '2026-10-15';
const dbDate = (d) => new Date(`${d}T00:00:00.000Z`);
const asAdmin = () => ({ Authorization: `Bearer ${makeAdminToken()}` });

const MORNING = { name: 'Morning', display_order: 1 };
const MIDDAY = { name: 'Midday', display_order: 2 };
const EVENING = { name: 'Evening', display_order: 3 };
const users = {
  ravi: { id: 11, username: 'ravi', role: 'salesperson', is_active: true, shift: MORNING },
  suresh: { id: 12, username: 'suresh', role: 'salesperson', is_active: true, shift: MIDDAY },
  kumar: { id: 13, username: 'kumar', role: 'salesperson', is_active: true, shift: EVENING },
  old: { id: 14, username: 'old', role: 'salesperson', is_active: false, shift: null }, // left the job
  admin: { id: 2, username: 'boss', role: 'admin', is_active: true, shift: null },
};
const customers = {
  1: { id: 1, name: 'Ramesh', mobile: '9000000001', is_active: true },
  2: { id: 2, name: 'Anil', mobile: '9000000002', is_active: true },
  3: { id: 3, name: 'Gita', mobile: '9000000003', is_active: true },
};

let entries;
let reversals;

const e = (id, customerId, type, amount, by, date = DAY, extra = {}) => ({
  id, customer_id: customerId, type, signed_amount: type === 'PAYMENT' ? -amount : amount,
  payment_mode: type === 'PAYMENT' ? 'CASH' : null, entry_date: dbDate(date), reverses_entry_id: null,
  created_by: by.id, products: [], customer: customers[customerId], creator: by, ...extra,
});

test.beforeEach(() => {
  const m = ctx.mockPrisma;
  entries = [
    e(1, 1, 'CREDIT_GIVEN', 500, users.ravi, '2026-10-01'), // before the day: balance only
    e(2, 1, 'CREDIT_GIVEN', 300, users.ravi, DAY, { products: [{ product_id: 7, quantity: 4, product: { name: 'Milk', unit: 'Packet' } }] }),
    e(3, 1, 'PAYMENT', 200, users.suresh, DAY, { payment_mode: 'UPI' }),
    e(4, 2, 'CREDIT_GIVEN', 150.5, users.kumar),
    e(5, 2, 'PAYMENT', 50, users.admin),
    e(6, 3, 'CREDIT_GIVEN', 80, users.old),
    e(7, 3, 'CREDIT_GIVEN', 999, users.ravi), // cancelled by an old reversal: left out
    e(8, 1, 'CREDIT_GIVEN', 40, users.ravi, '2026-10-16'), // after the day
  ];
  reversals = [{ reverses_entry_id: 7 }];
  const day = (d) => d.getTime();

  m.customerLedgerEntry.findMany.mockImplementation(async ({ where }) => {
    if (where.reverses_entry_id) return reversals.filter((r) => where.reverses_entry_id.in.includes(r.reverses_entry_id));
    return entries.filter((x) => day(x.entry_date) === day(where.entry_date) && where.type.in.includes(x.type));
  });
  m.user.findMany.mockImplementation(async ({ where }) =>
    Object.values(users).filter((u) => u.role === where.role && u.is_active === where.is_active));
  // Balances count every entry (the cancelled one too, as the ledger does); entry 7 and its reversal net to 0 here.
  m.customerLedgerEntry.groupBy.mockImplementation(async ({ where }) => {
    const sums = {};
    entries.filter((x) => x.id !== 7 && day(x.entry_date) <= where.entry_date.lte.getTime()
      && (!where.customer_id || where.customer_id.in.includes(x.customer_id)))
      .forEach((x) => { sums[x.customer_id] = (sums[x.customer_id] || 0) + Number(x.signed_amount); });
    return Object.entries(sums).map(([cid, sum]) => ({ customer_id: Number(cid), _sum: { signed_amount: sum } }));
  });
});

test(`GET ${URL}: entries cancelled by an old reversal are left out of every column and the totals`, async ({ request }) => {
  const res = await request.get(`${URL}?date=${DAY}`, { headers: asAdmin() });
  expect(res.status()).toBe(200);
  const body = await res.json();
  // ravi recorded 300 and 999 on the day; the 999 was cancelled by an old reversal
  expect(body.columns.find((c) => c.key === '11')).toMatchObject({ credit_given: 300, customers: 1 });
  expect(body.rows.find((r) => r.customer_id === 3).cells['11']).toBeUndefined();
  expect(body.totals.credit_given).toBe(300 + 150.5 + 80);
  expect(body.totals.recovered).toBe(200 + 50);
});
