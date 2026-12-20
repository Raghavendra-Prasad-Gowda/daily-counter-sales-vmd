import { test, expect } from '../src/fixtures';

// A whole business day on a far-past date of its own, with its own product: Morning → Midday → Evening.
// Needs a super admin (the rate for that date is backdated). The date, the day lock and every shift lock are
// released afterwards, so real days are never touched.

const PREV = 'Previous shift must be finalized before you can finalize your shift.';

test.describe('Full day: Morning → Midday → Evening', () => {
  test('stock flows shift to shift: each opening is the previous shift\'s closing, and the day adds up', async ({ day }) => {
    const { morning, midday, evening, save, read, aggregate } = day;

    // Morning: nothing to open with, 20 in, 5 left.
    expect((await save(morning, { stock_received: 20, night_stock: 5 }, true)).body).toEqual({ saved: 1, finalized: true });
    const m = await read(morning);
    expect(m).toMatchObject({ opening_stock: null, stock_received: 20, night_stock: 5, total_stock: 20, remaining: 15, shift_field: 'stock_5am' });

    // Midday opens with Morning's 5 once Morning is finalised: 5 + 10 + 4 (3 PM) + 2 (route return) = 21 in play, 6 left.
    expect((await read(midday)).opening_stock).toBe(5);
    expect((await save(midday, { stock_received: 10, stock_3pm_received: 4, route_return: 2, night_stock: 6 }, true)).status).toBe(200);
    expect(await read(midday)).toMatchObject({
      opening_stock: 5, stock_received: 10, stock_3pm_received: 4, route_return: 2, night_stock: 6,
      total_stock: 21, remaining: 15, shift_field: 'stock_12pm', has_route_return: true, is_last_shift: false,
    });

    // Evening opens with Midday's 6: 6 + 8 = 14, 3 left, 11 sold. Evening has no route return.
    expect((await read(evening)).opening_stock).toBe(6);
    expect((await save(evening, { stock_received: 8, route_return: 99, night_stock: 3 }, true)).status).toBe(200);
    expect(await read(evening)).toMatchObject({
      opening_stock: 6, stock_received: 8, night_stock: 3, total_stock: 14, remaining: 11,
      shift_field: 'stock_3pm', has_route_return: false, is_last_shift: true,
    });
    expect((await read(evening)).route_return).toBeUndefined();

    // The admin's day view carries the same numbers: 20 + (10 + 4) + 8 = 42 in, 2 returned, 3 left, 15 + 15 + 11 = 41 sold.
    const row = await aggregate();
    expect(row).toMatchObject({ total_intake: 42, total_route_return: 2, final_night_stock: 3, total_sold: 41, selling_price: 15, purchase_price: 10 });
    expect(row.shifts.map((s: any) => [s.opening, s.intake, s.night_stock, s.sold_qty])).toEqual([
      [0, 20, 5, 15],
      [5, 10, 6, 15],
      [6, 8, 3, 11],
    ]);
    expect(row.shifts.map((s: any) => s.is_finalized)).toEqual([true, true, true]);
    expect(row.shifts[1].intake_3pm).toBe(4);
    expect(row.shifts[1].route_return).toBe(2);
  });

  test('finalising the last shift carries its closing stock into the next day as the opening', async ({ day }) => {
    const { morning, midday, evening, save, aggregate, nextDate } = day;
    await save(morning, { stock_received: 9, night_stock: 4 }, true);
    await save(midday, { stock_received: 1, night_stock: 4 }, true);
    expect((await aggregate(nextDate))?.day_opening ?? null).toBeNull();

    await save(evening, { stock_received: 2, night_stock: 7 }, true);
    const next = await aggregate(nextDate);
    expect(next.day_opening).toBe(7);
    // The next day's Morning opens with it.
    expect(next.shifts[0].opening).toBe(7);
  });

  test('unlocking the day clears the next day\'s opening rows; locking it again brings them back', async ({ day, admin }) => {
    const { morning, midday, evening, save, aggregate, nextDate, date } = day;
    await save(morning, { stock_received: 5, night_stock: 5 }, true);
    await save(midday, { night_stock: 5 }, true);
    await save(evening, { night_stock: 5 }, true);
    expect((await aggregate(nextDate)).day_opening).toBe(5);

    const unlock = await admin.del(`/api/inventory/lock/${date}`);
    expect(unlock.status).toBe(200);
    expect((await aggregate(nextDate)).day_opening ?? null).toBeNull();

    const lock = await admin.post(`/api/inventory/lock/${date}`);
    expect(lock.status).toBe(200);
    expect((await aggregate(nextDate)).day_opening).toBe(5);
    // Locking again is safe and changes nothing.
    expect((await admin.post(`/api/inventory/lock/${date}`)).status).toBe(200);
    expect((await aggregate(nextDate)).day_opening).toBe(5);
  });
});

test.describe('Finalisation chain', () => {
  test('a later shift cannot finalise before the one before it', async ({ day }) => {
    const { midday, evening, save } = day;
    const mid = await save(midday, { stock_received: 1 }, true);
    expect(mid.status).toBe(400);
    expect(mid.body.message).toBe(PREV);
    const eve = await save(evening, { stock_received: 1 }, true);
    expect(eve.status).toBe(400);
    expect(eve.body.message).toBe(PREV);
  });

  test('a later shift can still save a draft; its opening stays unknown until the earlier shift is finalised', async ({ day }) => {
    const { morning, midday, save, read } = day;
    await save(morning, { stock_received: 12, night_stock: 2 });
    expect((await read(midday)).opening_stock).toBeNull();
    expect((await save(midday, { stock_received: 3 })).status).toBe(200);
    expect((await read(midday)).opening_stock).toBeNull();

    await save(morning, { stock_received: 12, night_stock: 2 }, true);
    expect((await read(midday)).opening_stock).toBe(2);
  });

  test('Evening cannot finalise while only Morning is done', async ({ day }) => {
    const { morning, evening, save } = day;
    await save(morning, { stock_received: 1 }, true);
    expect((await save(evening, { stock_received: 1 }, true)).body.message).toBe(PREV);
  });

  test('finalising marks the shift in the lock list and the admin day view, with who and when', async ({ day, admin, run }) => {
    const { morning, save, aggregate, date, shifts } = day;
    await save(morning, { stock_received: 1 }, true);
    const locks = (await admin.get(`/api/inventory/lock/shift-lock/${date}`)).body as any[];
    const mine = locks.find((l) => l.shift_id === shifts.morning);
    expect(mine).toMatchObject({ is_locked: true, credit_locked: true });
    expect(locks.find((l) => l.shift_id === shifts.midday).is_locked).toBe(false);
    const row = await aggregate();
    expect(row.shifts[0].is_finalized).toBe(true);
    expect(row.shifts[1].is_finalized).toBe(false);
    const day2 = (await admin.get(`/api/inventory/daily/${date}/aggregate`)).body;
    expect(day2.shifts.find((s: any) => s.shift_id === shifts.morning).finalized_by).toBe(run.salesperson!.username);
  });
});

test.describe('Locks stop the salesperson, not the admin', () => {
  test('after finalising, the shift cannot be edited until an admin unlocks it', async ({ day, admin }) => {
    const { morning, save, read, date, shifts } = day;
    await save(morning, { stock_received: 5, night_stock: 1 }, true);
    const refused = await save(morning, { stock_received: 9 });
    expect(refused.status).toBe(403);
    expect(refused.body.message).toBe('Your shift has been finalized and locked. Contact admin to unlock.');
    expect((await read(morning)).stock_received).toBe(5);

    expect((await admin.del(`/api/inventory/lock/shift-lock/${date}/${shifts.morning}`)).status).toBe(200);
    expect((await save(morning, { stock_received: 9 })).status).toBe(200);
    expect((await read(morning)).stock_received).toBe(9);
  });

  test('a stock-only shift lock stops stock entry; a credit-only lock does not', async ({ day, admin }) => {
    const { morning, save, date, shifts } = day;
    const url = `/api/inventory/lock/shift-lock/${date}/${shifts.morning}`;
    expect((await admin.post(`${url}?scope=credit`)).status).toBe(200);
    expect((await save(morning, { stock_received: 1 })).status).toBe(200);
    expect((await admin.del(`${url}?scope=credit`)).status).toBe(200);

    expect((await admin.post(`${url}?scope=stock`)).status).toBe(200);
    expect((await save(morning, { stock_received: 2 })).status).toBe(403);
    expect((await admin.del(`${url}?scope=stock`)).status).toBe(200);
    expect((await save(morning, { stock_received: 2 })).status).toBe(200);
  });

  test('a day lock stops every shift even when their own shift is open; unlocking reopens', async ({ day, admin }) => {
    const { morning, midday, save, date } = day;
    expect((await admin.post(`/api/inventory/lock/${date}`)).status).toBe(200);
    for (const who of [morning, midday]) {
      const res = await save(who, { stock_received: 1 });
      expect(res.status).toBe(403);
      expect(res.body.message).toBe('This inventory sheet has been locked by admin and cannot be edited.');
    }
    expect((await admin.del(`/api/inventory/lock/${date}`)).status).toBe(200);
    expect((await save(morning, { stock_received: 1 })).status).toBe(200);
  });

  test('an admin can still save stock on a locked day', async ({ day, admin }) => {
    const { date, product } = day;
    await admin.post(`/api/inventory/lock/${date}`);
    const res = await admin.post('/api/inventory/daily', { date, items: [{ product_id: product.id, stock_received: 1 }] });
    expect(res.status).toBe(200);
  });

  test('a locked shift does not stop the next shift from working', async ({ day }) => {
    const { morning, midday, save } = day;
    await save(morning, { stock_received: 4, night_stock: 4 }, true);
    expect((await save(midday, { stock_received: 1 })).status).toBe(200);
  });
});

test.describe('Per-shift column rules', () => {
  test('Morning writes the 5 AM column only; route return and 3 PM stock are ignored', async ({ day }) => {
    const { morning, save, read } = day;
    await save(morning, { stock_received: 6, route_return: 5, stock_3pm_received: 5, night_stock: 1 });
    const row = await read(morning);
    expect(row).toMatchObject({ stock_received: 6, total_stock: 6, remaining: 5, has_route_return: false });
    expect(row.route_return).toBeUndefined();
    expect(row.stock_3pm_received).toBeUndefined();
  });

  test('Midday keeps 12 PM and 3 PM stock separately and counts route return', async ({ day }) => {
    const { morning, midday, save, read } = day;
    await save(morning, { stock_received: 0, night_stock: 0 }, true);
    await save(midday, { stock_received: 3, stock_3pm_received: 2, route_return: 1, night_stock: 0 });
    expect(await read(midday)).toMatchObject({ stock_received: 3, stock_3pm_received: 2, route_return: 1, total_stock: 6, remaining: 6 });
  });

  test('saving again replaces the shift\'s numbers; a field left out falls back to 0', async ({ day }) => {
    const { morning, save, read } = day;
    await save(morning, { stock_received: 10, night_stock: 4 });
    await save(morning, { stock_received: 7 });
    expect(await read(morning)).toMatchObject({ stock_received: 7, night_stock: 0, remaining: 7 });
  });

  test('closing stock above what was in play gives a negative sold quantity (it is not rejected)', async ({ day }) => {
    const { morning, save, read } = day;
    expect((await save(morning, { stock_received: 2, night_stock: 5 })).status).toBe(200);
    expect((await read(morning)).remaining).toBe(-3);
  });

  test('the selling price on the row is the rate for that date and the cost follows it', async ({ day }) => {
    const { morning, save, read } = day;
    await save(morning, { stock_received: 8, night_stock: 3 });
    expect(await read(morning)).toMatchObject({ selling_price: 15, remaining: 5, total_cost: 75 });
  });

  test('several products are saved in one request', async ({ day, make }) => {
    const { morning, date, product } = day;
    const other = await make.product();
    const res = await morning.post('/api/inventory/daily', {
      date,
      items: [{ product_id: product.id, stock_received: 1 }, { product_id: other.id, stock_received: 2 }],
    });
    expect(res.body).toEqual({ saved: 2, finalized: false });
  });
});

test.describe('Range and shifts-summary views of the flow', () => {
  test('the shifts summary lists each salesperson with their numbers', async ({ day, admin, run }) => {
    const { morning, save, date, product } = day;
    await save(morning, { stock_received: 5, night_stock: 2 }, true);
    const res = await admin.get(`/api/inventory/daily/${date}/shifts-summary`);
    expect(res.status).toBe(200);
    const text = JSON.stringify(res.body.Morning);
    expect(text).toContain(run.salesperson!.username);
    expect(text).toContain(product.name);
  });

  test('the range aggregate sums the days in the range and filters by salesperson', async ({ day, admin, run }) => {
    const { morning, save, date } = day;
    await save(morning, { stock_received: 6, night_stock: 1 });
    const range = await admin.get(`/api/inventory/range/aggregate?startDate=${date}&endDate=${date}`);
    expect(range.status).toBe(200);
    const row = (range.body.products as any[]).find((p) => p.product_id === day.product.id);
    expect(row.total_intake).toBe(6);
    expect(row.purchase_price).toBe(10);

    const mine = await admin.get(`/api/inventory/range/aggregate?startDate=${date}&endDate=${date}&userId=${run.salesperson!.id}`);
    expect((mine.body.products as any[]).find((p) => p.product_id === day.product.id).total_intake).toBe(6);
    const other = await admin.get(`/api/inventory/range/aggregate?startDate=${date}&endDate=${date}&userId=99999999`);
    expect((other.body.products as any[]).find((p) => p.product_id === day.product.id)?.total_intake ?? 0).toBe(0);
  });
});
