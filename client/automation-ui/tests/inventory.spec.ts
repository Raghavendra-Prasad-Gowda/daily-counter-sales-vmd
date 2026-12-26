import crypto from 'node:crypto';
import { istDate } from '../src/dates';
import { test, expect } from '../src/fixtures';
import { InventoryPage } from '../src/pages/inventory';

// The stock sheet, driven by the salespersons who fill it in, on a far-past day of its own (see the `day` fixture):
// its own product sold at ₹15, so the numbers below are worked out from what each test types.

test.describe('Stock entry (salesperson)', () => {
  test('Morning enters stock, the row adds up, and the saved figures survive a reload', async ({ day }) => {
    const page = await day.open('morning');
    const sheet = new InventoryPage(page);
    const p = day.product.name;
    await sheet.open(day.date);

    // Nothing carried over from the night before: the opening shows "—".
    expect((await sheet.cells(p)).opening).toBe('—');
    await sheet.received(p).fill('40');
    await sheet.remaining(p).fill('12');
    // 0 + 40 in, 12 left → 28 sold × ₹15 = ₹420.
    await expect.poll(() => sheet.cells(p)).toMatchObject({ total: '40.00', sold: '28.00', price: '15.00', sales: '₹420.00' });
    await expect(sheet.shiftSales()).toHaveText('420.00');

    await sheet.save();
    await sheet.expectDone('Entries saved. You can continue editing until you Finalize.');

    await page.reload();
    await sheet.open(day.date);
    await expect(sheet.received(p)).toHaveValue('40');
    await expect(sheet.remaining(p)).toHaveValue('12');
    await expect.poll(() => sheet.cells(p)).toMatchObject({ sold: '28.00', sales: '₹420.00' });
  });

  test('more left than was in play shows a negative sale; a negative quantity is flagged but can be saved', async ({ day }) => {
    const page = await day.open('morning');
    const sheet = new InventoryPage(page);
    const p = day.product.name;
    await sheet.open(day.date);

    // 10 in, 25 "left": the row shows −15 sold (−₹225) so the salesperson can see the typo.
    await sheet.received(p).fill('10');
    await sheet.remaining(p).fill('25');
    await expect.poll(() => sheet.cells(p)).toMatchObject({ sold: '-15.00', sales: '-₹225.00' });

    // A negative quantity (e.g. a correction) is flagged in red but accepted: -3 in, 2 left → −5 sold.
    await sheet.received(p).fill('-3');
    await sheet.remaining(p).fill('2');
    await expect(page.getByText('Negative values detected (marked in red). Please verify before saving.')).toBeVisible();
    await sheet.save();
    await sheet.expectDone('Entries saved. You can continue editing until you Finalize.');

    await page.reload();
    await sheet.open(day.date);
    await expect(sheet.received(p)).toHaveValue('-3');
    await expect.poll(() => sheet.cells(p)).toMatchObject({ sold: '-5.00', sales: '-₹75.00' });
  });

  test('a shift cannot finalise before the one before it; then it opens with that shift\'s closing stock', async ({ day }) => {
    const p = day.product.name;
    const midPage = await day.open('midday');
    const mid = new InventoryPage(midPage);
    await mid.open(day.date);

    // Morning has not submitted: Midday is warned, has no opening and cannot finalise.
    await expect(midPage.getByText(`The ${day.shifts.morning.name} shift has not submitted yet.`)).toBeVisible();
    await expect(mid.finalizeButton()).toBeDisabled();
    await expect(mid.finalizeButton()).toHaveAttribute('title', 'Previous shift must be finalized first');
    expect((await mid.cells(p)).opening).toBe('—');

    // Morning finalises in its own browser: its sheet locks.
    const mornPage = await day.open('morning');
    const morn = new InventoryPage(mornPage);
    await morn.open(day.date);
    await morn.received(p).fill('30');
    await morn.remaining(p).fill('8');
    await morn.finalize();
    await morn.expectDone('Entries finalized and submitted! Your shift is now locked.');
    await expect(mornPage.getByText('Your shift has been submitted — stock entries are locked.')).toBeVisible();
    await expect(mornPage.getByText('Shift Finalized').first()).toBeVisible();
    await expect(morn.remaining(p)).toBeDisabled();

    // Midday now opens with Morning's 8: 8 + 10 + 4 (3 PM) + 2 (returns) = 24, 5 left → 19 sold × ₹15 = ₹285.
    await midPage.reload();
    await mid.open(day.date);
    await expect(midPage.getByText(/has not submitted yet/)).toBeHidden();
    await expect.poll(() => mid.cells(p)).toMatchObject({ opening: '8.00' });
    await mid.received(p).fill('10');
    await mid.pm3(p).fill('4');
    await mid.routeReturn(p).fill('2');
    await mid.remaining(p).fill('5');
    await expect.poll(() => mid.cells(p)).toMatchObject({ total: '24.00', sold: '19.00', sales: '₹285.00' });
    await expect(mid.finalizeButton()).toBeEnabled();
    await mid.finalize();
    await mid.expectDone('Entries finalized and submitted! Your shift is now locked.');

    // Evening has no 3 PM or route-return column, and opens with Midday's 5.
    const evePage = await day.open('evening');
    const eve = new InventoryPage(evePage);
    await eve.open(day.date);
    await expect.poll(() => eve.cells(p)).toMatchObject({ opening: '5.00' });
    await expect(eve.pm3(p)).toHaveCount(0);
    await expect(eve.routeReturn(p)).toHaveCount(0);
  });

  test('a day locked by the admin is read-only for the salesperson', async ({ day, adminApi }) => {
    await day.save('morning', { stock_received: 6, night_stock: 1 });
    await adminApi.must('POST', `/api/inventory/lock/${day.date}`);

    const page = await day.open('morning');
    const sheet = new InventoryPage(page);
    await sheet.open(day.date);
    await expect(page.getByText('This inventory sheet is locked for the day')).toBeVisible();
    await expect(sheet.received(day.product.name)).toBeDisabled();
    await expect(sheet.received(day.product.name)).toHaveValue('6');
    await expect(sheet.saveButton()).toBeDisabled();
  });
});

test.describe('Auto-lock', () => {
  test('a past date nobody unlocked is closed to the salesperson until the admin unlocks the day and the shift', async ({ salesPage, adminApi, run, onCleanup }) => {
    const indiaHour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hour12: false }).format(new Date()));
    test.skip(indiaHour < 1, 'before 1 AM India nothing is auto-locked');
    const date = istDate(-(3650 + crypto.randomInt(0, 33000)));
    onCleanup(() => adminApi.del(`/api/inventory/lock/${date}`));
    const banner = salesPage.getByText('This inventory sheet is locked for the day');

    const sheet = new InventoryPage(salesPage);
    await sheet.open(date);
    await expect(banner).toBeVisible();
    await expect(sheet.saveButton()).toHaveCount(0); // a finalized shift shows "Shift Finalized" instead

    await adminApi.must('DELETE', `/api/inventory/lock/${date}`);
    await adminApi.must('DELETE', `/api/inventory/lock/shift-lock/${date}/${run.sales!.shiftId}`);
    await salesPage.reload();
    await sheet.open(date);
    await expect(banner).toHaveCount(0);
    await expect(sheet.saveButton()).toBeEnabled();
  });
});

test.describe('Locks (admin)', () => {
  test('the admin locks and unlocks the day and each shift\'s stock and credit separately', async ({ day, adminPage, adminApi }) => {
    const sheet = new InventoryPage(adminPage);
    const morning = day.shifts.morning.name;
    // The day starts admin-unlocked (open), see the `day` fixture.
    await sheet.open(day.date, { sheet: false });
    await expect(sheet.dayLockButton()).toHaveText(/Lock Day/);
    await sheet.dayLockButton().click();
    await sheet.common.confirm('Lock Sheet', 'Yes, Lock');
    await sheet.common.expectSuccess('Sheet locked successfully');
    await expect(sheet.dayLockButton()).toHaveText(/Unlock Day/);
    expect((await adminApi.must('GET', `/api/inventory/lock/${day.date}`)).is_locked).toBe(true);

    await sheet.dayLockButton().click();
    await sheet.common.confirm('Unlock Sheet', 'Yes, Unlock');
    await sheet.common.expectSuccess('Sheet unlocked successfully');
    await expect(sheet.dayLockButton()).toHaveText(/Lock Day/);

    // Shift locks: stock and credit are independent.
    await sheet.shiftLock('Stock entries', morning, 'Lock').click();
    await sheet.common.confirm(`Lock ${morning} — Stock entries`, 'Yes, Lock Stock');
    await sheet.common.expectSuccess('Stock entries locked successfully');
    await expect(sheet.shiftLock('Stock entries', morning, 'Unlock')).toBeVisible();
    await expect(sheet.shiftLock('Customer credit', morning, 'Lock')).toBeVisible();

    const locks = await adminApi.must('GET', `/api/inventory/lock/shift-lock/${day.date}`);
    const row = locks.find((l: any) => l.shift_id === day.shifts.morning.id);
    expect(row).toMatchObject({ is_locked: true, credit_locked: false });

    await adminPage.reload();
    await sheet.open(day.date, { sheet: false });
    await expect(sheet.shiftLock('Stock entries', morning, 'Unlock')).toBeVisible();
  });
});
