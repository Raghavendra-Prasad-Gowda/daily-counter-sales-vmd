import { test, expect } from '../src/fixtures';
import { istDate } from '../src/dates';

// Locks are exercised on a date far in the future, so a leftover lock can never block real stock entry.
const FAR = istDate(4000);

test.describe('Day locks', () => {
  test('an admin locks and unlocks a day; the status follows', async ({ admin, onCleanup }) => {
    onCleanup(() => admin.del(`/api/inventory/lock/${FAR}`));

    const before = await admin.get(`/api/inventory/lock/${FAR}`);
    expect(before.status).toBe(200);
    expect(before.body.is_locked).toBe(false);

    const lock = await admin.post(`/api/inventory/lock/${FAR}`);
    expect(lock.status).toBe(200);
    expect(lock.body.is_locked).toBe(true);
    expect((await admin.get(`/api/inventory/lock/${FAR}`)).body.is_locked).toBe(true);

    const unlock = await admin.del(`/api/inventory/lock/${FAR}`);
    expect(unlock.status).toBe(200);
    expect(unlock.body.is_locked).toBe(false);
    expect((await admin.get(`/api/inventory/lock/${FAR}`)).body.is_locked).toBe(false);
  });

  test('locking twice is safe (idempotent)', async ({ admin, onCleanup }) => {
    onCleanup(() => admin.del(`/api/inventory/lock/${FAR}`));
    expect((await admin.post(`/api/inventory/lock/${FAR}`)).status).toBe(200);
    expect((await admin.post(`/api/inventory/lock/${FAR}`)).status).toBe(200);
  });

  test('a malformed date is a validation error', async ({ admin }) => {
    const res = await admin.post('/api/inventory/lock/not-a-date');
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Invalid date format. Use YYYY-MM-DD');
  });
});

test.describe('Shift locks', () => {
  test('an admin locks the stock side of one shift and unlocks it again', async ({ admin, run, onCleanup }) => {
    const shiftId = run.salesperson!.shiftId;
    onCleanup(() => admin.del(`/api/inventory/lock/shift-lock/${FAR}/${shiftId}`));

    const lock = await admin.post(`/api/inventory/lock/shift-lock/${FAR}/${shiftId}?scope=stock`);
    expect(lock.status).toBe(200);
    expect(lock.body.is_locked).toBe(true);
    expect(lock.body.credit_locked).toBe(false);

    const status = await admin.get(`/api/inventory/lock/shift-lock/${FAR}`);
    const row = (status.body as any[]).find((s) => s.shift_id === shiftId);
    expect(row.is_locked).toBe(true);
    expect(row.credit_locked).toBe(false);

    const unlock = await admin.del(`/api/inventory/lock/shift-lock/${FAR}/${shiftId}?scope=stock`);
    expect(unlock.status).toBe(200);
    expect(unlock.body.is_locked).toBe(false);
  });

  test('an unknown scope is refused', async ({ admin, run }) => {
    const res = await admin.post(`/api/inventory/lock/shift-lock/${FAR}/${run.salesperson!.shiftId}?scope=nope`);
    expect(res.status).toBe(400);
    expect(res.body.message).toBe("Invalid scope. Use 'stock', 'credit' or 'both'");
  });

  test('the status lists every shift', async ({ sales }) => {
    const res = await sales.get(`/api/inventory/lock/shift-lock/${FAR}`);
    expect(res.status).toBe(200);
    expect((res.body as any[]).length).toBeGreaterThanOrEqual(3);
    for (const s of res.body as any[]) expect(s).toEqual(expect.objectContaining({ shift_id: expect.any(Number), is_locked: false }));
  });
});

// Finalising locks the whole shift for today for EVERY salesperson on it, so this changes state real users share.
// It runs only when selected on purpose (excluded from the staging gate) and always unlocks afterwards.
test.describe('Shift finalisation @shared-state', () => {
  test('finalising locks the salesperson shift and further edits are refused; an admin unlock reopens it', async ({ admin, sales, make, run, onCleanup }) => {
    const today = istDate();
    const shiftId = run.salesperson!.shiftId;
    onCleanup(() => admin.del(`/api/inventory/lock/shift-lock/${today}/${shiftId}`));

    const product = await make.product();
    const done = await sales.post('/api/inventory/daily', { date: today, items: [{ product_id: product.id, stock_received: 6 }], finalize: true });
    expect(done.status).toBe(200);
    expect(done.body.finalized).toBe(true);

    const status = await admin.get(`/api/inventory/lock/shift-lock/${today}`);
    const row = (status.body as any[]).find((s) => s.shift_id === shiftId);
    expect(row.is_locked).toBe(true);
    expect(row.credit_locked).toBe(true);

    const again = await sales.post('/api/inventory/daily', { date: today, items: [{ product_id: product.id, stock_received: 9 }] });
    expect(again.status).toBe(403);

    expect((await admin.del(`/api/inventory/lock/shift-lock/${today}/${shiftId}`)).status).toBe(200);
    const reopened = await sales.post('/api/inventory/daily', { date: today, items: [{ product_id: product.id, stock_received: 9 }] });
    expect(reopened.status).toBe(200);
  });
});
