import { test, expect } from '../src/fixtures';
import crypto from 'node:crypto';
import { Api } from '../src/api';

// Business scenarios a regression most often breaks and the other specs do not pin down:
//   1. the opening-stock hand-over on the date edges of a calendar (month end, year end, leap day),
//   2. a stock chain that runs over several days,
//   3. what an admin lock / unlock does to rows a salesperson already entered on the next day,
//   4. re-finalising a shift after an admin reopened it,
//   5. the same action sent twice or at the same moment (a double click, a slow network, two people).
// Every date is far in the past and owned by the test, like the `day` fixture: real days are never touched.

/**
 * A date with the given month and day in a random year 10 to 99 years back. A rerun then never meets the rows, locks or
 * auto-locks an earlier run left on the same date (reading a past day auto-locks it, and only `date` is released afterwards).
 * `leapYear` picks a leap or a normal year, for the days around 29 February.
 */
function farDate(monthDay: string, leapYear = false): string {
  for (;;) {
    const y = 1927 + crypto.randomInt(0, 89);
    if ((y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) === leapYear) return `${y}-${monthDay}`;
  }
}

test.describe('Opening stock on calendar edges', () => {
  // The next day is worked out by the server, so a bug in its date arithmetic shows up only on these dates.
  // [label, month-day, leap year?, month-day of the next day]
  const edges: Array<[string, string, boolean, string]> = [
    ['end of a 30-day month', '04-30', false, '05-01'],
    ['end of a 31-day month', '07-31', false, '08-01'],
    ['end of February in a normal year', '02-28', false, '03-01'],
    ['leap day', '02-29', true, '03-01'],
    ['the day before a leap day', '02-28', true, '02-29'],
    ['New Year\'s Eve', '12-31', false, '01-01'],
  ];

  for (const [label, monthDay, leap, nextMonthDay] of edges) {
    test(`the closing stock on ${label} (${monthDay}) opens ${nextMonthDay}; unlock clears it and lock brings it back`, async ({ dayOn, admin }) => {
      const date = farDate(monthDay, leap);
      const d = await dayOn(date);
      const next = d.nextDate;
      // The next calendar day is the one the test expects (the server works it out on its own, this is the fixture's UTC maths).
      expect(next.slice(5)).toBe(nextMonthDay);

      for (const [who, fields] of [
        [d.morning, { stock_received: 12, night_stock: 4 }],
        [d.midday, { stock_received: 3, night_stock: 5 }],
        [d.evening, { stock_received: 6, night_stock: 7 }],
      ] as const) {
        const res = await d.save(who, fields, true);
        expect(res.status, JSON.stringify(res.body)).toBe(200);
      }

      // Finalising the last shift carries its 7 into the next calendar day, and only there.
      expect((await d.aggregate(next)).day_opening).toBe(7);
      expect(((await d.aggregate(date)) as any).day_opening ?? 0).toBe(0);
      expect((await d.aggregate(next)).shifts[0].opening).toBe(7);

      expect((await admin.del(`/api/inventory/lock/${date}`)).status).toBe(200);
      expect((await d.aggregate(next)).day_opening ?? null).toBeNull();

      expect((await admin.post(`/api/inventory/lock/${date}`)).status).toBe(200);
      expect((await d.aggregate(next)).day_opening).toBe(7);
    });
  }
});

test.describe('A chain of days', () => {
  test('each day opens with the previous day\'s closing and the totals add up over three days', async ({ dayOn, admin, run, onCleanup, openDay }) => {
    // Across New Year, so the chain also crosses a month and a year.
    const year = 1927 + crypto.randomInt(0, 88);
    const d1 = await dayOn(`${year}-12-30`);
    const d2 = `${year}-12-31`;
    const d3 = `${year + 1}-01-01`;
    // Days 2 and 3 are the salespersons' to work on: open them (an earlier run may have left them locked).
    await openDay(d2);
    await openDay(d3);
    const [m, mid, eve] = [d1.shifts.morning, d1.shifts.midday, d1.shifts.evening];
    onCleanup(async () => {
      // Its own client: the `admin` fixture is already closed when the undo actions run.
      const cleaner = await Api.create(run.adminToken);
      for (const date of [d2, d3]) {
        for (const id of [m, mid, eve]) await cleaner.del(`/api/inventory/lock/shift-lock/${date}/${id}`);
        await cleaner.del(`/api/inventory/lock/${date}`);
      }
      await cleaner.dispose();
    });
    const saveOn = (date: string, who: Api, fields: Record<string, unknown>, finalize = true) =>
      who.post('/api/inventory/daily', { date, items: [{ product_id: d1.product.id, ...fields }], finalize });
    const readOn = async (date: string, who: Api) =>
      ((await who.get(`/api/inventory/daily/${date}`)).body as any[]).find((r) => r.product_id === d1.product.id);

    // Day 1 closes with 7.
    for (const [who, fields] of [
      [d1.morning, { stock_received: 10, night_stock: 4 }],
      [d1.midday, { stock_received: 2, night_stock: 5 }],
      [d1.evening, { stock_received: 3, night_stock: 7 }],
    ] as const) {
      const res = await d1.save(who, fields, true);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    }

    // Day 2 opens with 7: Morning takes 3 and leaves 2, Midday 4 and 1, Evening 6 and 5.
    expect((await readOn(d2, d1.morning)).opening_stock).toBe(7);
    expect((await saveOn(d2, d1.morning, { stock_received: 3, night_stock: 2 })).status).toBe(200);
    expect((await readOn(d2, d1.midday)).opening_stock).toBe(2);
    expect((await saveOn(d2, d1.midday, { stock_received: 4, night_stock: 1 })).status).toBe(200);
    expect((await readOn(d2, d1.evening)).opening_stock).toBe(1);
    expect((await saveOn(d2, d1.evening, { stock_received: 6, night_stock: 5 })).status).toBe(200);

    // Day 3 opens with 5, and day 2's own figures are 7 + 13 in, 5 left, 15 sold.
    expect((await d1.aggregate(d3)).day_opening).toBe(5);
    expect(await d1.aggregate(d2)).toMatchObject({ day_opening: 7, total_intake: 13, final_night_stock: 5, total_sold: 15 });

    // The range view adds up the intake of both days: 10 + 2 + 3 on day 1, 3 + 4 + 6 on day 2.
    const range = await admin.get(`/api/inventory/range/aggregate?startDate=${d1.date}&endDate=${d2}`);
    expect(range.status).toBe(200);
    const row = (range.body.products as any[]).find((p) => p.product_id === d1.product.id);
    expect(row.total_intake).toBe(10 + 2 + 3 + 3 + 4 + 6);
  });
});

test.describe('Next day\'s own entries and the previous day\'s lock', () => {
  test('stock the next day\'s Morning already entered survives lock, unlock and re-lock', async ({ dayOn, admin }) => {
    const d = await dayOn(farDate('06-10'));
    const nextMorning = (who: Api) =>
      who.post('/api/inventory/daily', { date: d.nextDate, items: [{ product_id: d.product.id, stock_received: 9 }], finalize: false });
    const readNext = async () =>
      ((await d.morning.get(`/api/inventory/daily/${d.nextDate}`)).body as any[]).find((r) => r.product_id === d.product.id);

    // Tomorrow is open for entry (a past day left locked by an earlier read would refuse the salesperson).
    expect((await admin.del(`/api/inventory/lock/${d.nextDate}`)).status).toBe(200);

    // Tomorrow's Morning has typed its intake before today is closed: no opening yet.
    expect((await nextMorning(d.morning)).status).toBe(200);
    expect(await readNext()).toMatchObject({ opening_stock: null, stock_received: 9 });

    // Today's closing stock arrives (day lock, no finalising): the opening appears, the intake stays.
    await d.save(d.evening, { night_stock: 7 });
    expect((await admin.post(`/api/inventory/lock/${d.date}`)).status).toBe(200);
    expect(await readNext()).toMatchObject({ opening_stock: 7, stock_received: 9 });

    // Unlock: the opening goes, the intake is not touched.
    expect((await admin.del(`/api/inventory/lock/${d.date}`)).status).toBe(200);
    expect(await readNext()).toMatchObject({ opening_stock: null, stock_received: 9 });

    // A correction to today's closing stock is picked up by the next lock, and the intake is still there.
    await d.save(d.evening, { night_stock: 11 });
    expect((await admin.post(`/api/inventory/lock/${d.date}`)).status).toBe(200);
    expect(await readNext()).toMatchObject({ opening_stock: 11, stock_received: 9 });
  });

  test('an unlocked day that is locked by hand opens the next day with zero for a product nobody closed', async ({ dayOn, admin }) => {
    const d = await dayOn(farDate('06-12'));
    // Nobody saved this product on the day at all.
    expect((await admin.post(`/api/inventory/lock/${d.date}`)).status).toBe(200);
    expect((await d.aggregate(d.nextDate)).day_opening).toBe(0);
  });
});

test.describe('Re-finalising a shift', () => {
  test('after an admin reopens the last shift, new closing stock replaces the opening it handed over', async ({ dayOn, admin }) => {
    const d = await dayOn(farDate('09-15'));
    await d.save(d.morning, { stock_received: 10, night_stock: 4 }, true);
    await d.save(d.midday, { night_stock: 4 }, true);
    await d.save(d.evening, { stock_received: 1, night_stock: 3 }, true);
    expect((await d.aggregate(d.nextDate)).day_opening).toBe(3);

    // Locked: the salesperson cannot change it, and the hand-over is not disturbed.
    expect((await d.save(d.evening, { night_stock: 99 }, true)).status).toBe(403);
    expect((await d.aggregate(d.nextDate)).day_opening).toBe(3);

    // The admin reopens the shift; the salesperson corrects the closing stock and finalises again.
    expect((await admin.del(`/api/inventory/lock/shift-lock/${d.date}/${d.shifts.evening}`)).status).toBe(200);
    expect((await d.save(d.evening, { stock_received: 1, night_stock: 8 }, true)).status).toBe(200);
    expect((await d.aggregate(d.nextDate)).day_opening).toBe(8);
    // Midday closed with 4, so Evening has 4 + 1 = 5 in play and 8 left: sold is 5 - 8 = -3.
    expect(await d.read(d.evening)).toMatchObject({ opening_stock: 4, total_stock: 5, night_stock: 8, remaining: -3 });
  });

  test('reopening the first shift does not erase what later shifts already saved', async ({ dayOn, admin }) => {
    const d = await dayOn(farDate('09-16'));
    await d.save(d.morning, { stock_received: 10, night_stock: 4 }, true);
    await d.save(d.midday, { stock_received: 2, night_stock: 3 }, true);

    expect((await admin.del(`/api/inventory/lock/shift-lock/${d.date}/${d.shifts.morning}`)).status).toBe(200);
    // Morning corrects its closing stock; Midday's own figures are unchanged and it keeps its finalised state.
    expect((await d.save(d.morning, { stock_received: 10, night_stock: 6 }, true)).status).toBe(200);
    expect(await d.read(d.midday)).toMatchObject({ stock_received: 2, night_stock: 3, opening_stock: 6 });
  });
});

test.describe('The same request twice, or at the same moment', () => {
  test('a double-clicked stock save leaves one row with the saved numbers', async ({ dayOn }) => {
    const d = await dayOn(farDate('10-05'));
    const results = await Promise.all(
      Array.from({ length: 5 }, () => d.save(d.morning, { stock_received: 8, night_stock: 3 })),
    );
    expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    const rows = ((await d.morning.get(`/api/inventory/daily/${d.date}`)).body as any[]).filter((r) => r.product_id === d.product.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ stock_received: 8, night_stock: 3 });
  });

  test('a double-clicked Finalise finalises once and hands over once', async ({ dayOn, admin }) => {
    const d = await dayOn(farDate('10-06'));
    await d.save(d.morning, { stock_received: 5, night_stock: 5 }, true);
    await d.save(d.midday, { night_stock: 5 }, true);
    const results = await Promise.all(Array.from({ length: 4 }, () => d.save(d.evening, { stock_received: 2, night_stock: 6 }, true)));
    // One wins; the others are the same success or a refusal because the shift is now locked. Whatever the others say, it is
    // never a server error, and the data is right: see the @known-defect test below for the 400 that a clean answer would not be.
    for (const r of results) expect([200, 400, 403], JSON.stringify(r.body)).toContain(r.status);
    expect(results.some((r) => r.status === 200)).toBe(true);
    expect((await d.aggregate(d.nextDate)).day_opening).toBe(6);
    const locks = ((await admin.get(`/api/inventory/lock/shift-lock/${d.date}`)).body as any[]).filter((l) => l.shift_id === d.shifts.evening);
    expect(locks).toHaveLength(1);
    expect(locks[0].is_locked).toBe(true);
    expect(await d.read(d.evening)).toMatchObject({ stock_received: 2, night_stock: 6 });
  });

  // Finalise sent several times at once (a double click, a slow network) sometimes gets "A record with those values already
  // exists" (400) for one of the copies: the unique-key error of a concurrent upsert reaches the global handler. The data is
  // right (the test above) but the user is told their save failed. Roughly 4 in 100 rounds, so the test plays 40 days.
  // Remove @known-defect when a duplicate Finalise always gets a plain 200 or 403.
  test('a double-clicked Finalise never answers "already exists" @known-defect', async ({ dayOn }) => {
    const bad: string[] = [];
    for (let round = 0; round < 40; round++) {
      const d = await dayOn(farDate('10-09'));
      await d.save(d.morning, { stock_received: 5, night_stock: 5 }, true);
      await d.save(d.midday, { night_stock: 5 }, true);
      const results = await Promise.all(Array.from({ length: 4 }, () => d.save(d.evening, { stock_received: 2, night_stock: 6 }, true)));
      for (const r of results) if (![200, 403].includes(r.status)) bad.push(`${r.status} ${JSON.stringify(r.body)}`);
    }
    expect(bad).toEqual([]);
  });

  test('several admins locking the same day at once lock it once and open the next day correctly', async ({ dayOn, admin }) => {
    const d = await dayOn(farDate('10-07'));
    await d.save(d.evening, { night_stock: 9 });
    const results = await Promise.all(Array.from({ length: 4 }, () => admin.post(`/api/inventory/lock/${d.date}`)));
    expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    expect((await admin.get(`/api/inventory/lock/${d.date}`)).body).toMatchObject({ is_locked: true, can_edit: false });
    expect((await d.aggregate(d.nextDate)).day_opening).toBe(9);
  });

  test('two salespersons on one shift saving at the same moment both keep their numbers', async ({ dayOn, admin, make }) => {
    const d = await dayOn(farDate('10-08'));
    const other = await make.salesperson();
    const login = await Api.login(other.username, other.password);
    expect(login.status).toBe(200);
    const second = await Api.create(login.body.accessToken);
    try {
      const [a, b] = await Promise.all([
        d.save(d.morning, { stock_received: 6, night_stock: 1 }),
        d.save(second, { stock_received: 4, night_stock: 2 }),
      ]);
      expect([a.status, b.status]).toEqual([200, 200]);
      expect(await d.aggregate()).toMatchObject({ total_intake: 10, final_night_stock: 0 });
      const shifts = (await admin.get(`/api/inventory/daily/${d.date}/shifts-summary`)).body;
      expect(JSON.stringify(shifts)).toContain(String(d.product.id));
    } finally {
      await second.dispose();
    }
  });
});

test.describe('Customer credit under concurrent requests', () => {
  test('the same credit sent three times at once is recorded once', async ({ sales, make, admin }) => {
    const customer = await make.customer();
    const body = { type: 'CREDIT_GIVEN', amount: 45 };
    const results = await Promise.all(Array.from({ length: 3 }, () => sales.post(`/api/sales-credit/customers/${customer.id}/entries`, body)));
    const statuses = results.map((r) => r.status).sort();
    const ledger = (await admin.get(`/api/customers/${customer.id}/ledger?limit=100`)).body;
    expect(ledger.entries, JSON.stringify(statuses)).toHaveLength(1);
    expect(ledger.balance).toBe(45);
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
  });

  test('two payments that together exceed the balance cannot both be taken', async ({ admin, make }) => {
    const customer = await make.customer();
    expect((await admin.post(`/api/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 100 })).status).toBe(201);
    const results = await Promise.all([
      admin.post(`/api/customers/${customer.id}/entries`, { type: 'PAYMENT', amount: 80, payment_mode: 'CASH' }),
      admin.post(`/api/customers/${customer.id}/entries`, { type: 'PAYMENT', amount: 70, payment_mode: 'CASH' }),
    ]);
    const ledger = (await admin.get(`/api/customers/${customer.id}/ledger?limit=100`)).body;
    expect(results.filter((r) => r.status === 201), JSON.stringify(results.map((r) => r.body))).toHaveLength(1);
    expect(ledger.balance).toBeGreaterThanOrEqual(0);
  });
});

test.describe('A salesperson whose account changed keeps no access they should not have', () => {
  // Sign-in is refused for a deactivated account, but the token it already holds (valid for 2 hours) still reads and WRITES
  // stock, rates and reports: only /api/sales-credit re-checks the account (`isSalesperson`). `verifyToken` does not.
  // Remove @known-defect when the server refuses such a token everywhere.
  test('a deactivated salesperson\'s old token no longer reads or writes stock @known-defect', async ({ dayOn, admin, make }) => {
    const d = await dayOn(farDate('11-03'));
    const person = await make.salesperson();
    const login = await Api.login(person.username, person.password);
    const token = login.body.accessToken as string;
    const them = await Api.create(token);
    try {
      expect((await them.get(`/api/inventory/daily/${d.date}`)).status).toBe(200);
      expect((await admin.put(`/api/users/${person.id}`, { is_active: false })).status).toBe(200);
      const read = await them.get(`/api/inventory/daily/${d.date}`);
      const write = await d.save(them, { stock_received: 5 });
      expect(read.status, JSON.stringify(read.body)).toBe(401);
      expect(write.status, JSON.stringify(write.body)).toBe(401);
      // ... and nothing was written.
      expect((await d.aggregate())?.total_intake ?? 0).toBe(0);
    } finally {
      await them.dispose();
    }
  });
});
