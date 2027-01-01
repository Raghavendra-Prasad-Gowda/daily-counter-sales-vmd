import { test, expect } from '../src/fixtures';
import { addDays } from '../src/dates';
import { AggregatedPage, BreakdownPage, DashboardPage, ReportsPage } from '../src/pages/sales';

// One whole business day on a far-past date of its own (the `day` fixture: its own product, bought at ₹10 and sold
// at ₹15), filled in by the three shifts and finalised in order, then read back on every screen that sums it up.
//
//   Morning  0 open + 20 in            → 5 left  → 15 sold → ₹225 sales, ₹75 profit
//   Midday   5 open + 10 + 4 (3 PM) + 2 (returns) → 6 left  → 15 sold → ₹225, ₹75
//   Evening  6 open + 8 in             → 3 left  → 11 sold → ₹165, ₹55
//   Day      42 in + 2 returned = 44 received, 41 sold, 3 left → ₹615 sales, ₹205 profit

test.describe('Sales summaries for one day', () => {
  test.beforeEach(async ({ day }) => {
    await day.save('morning', { stock_received: 20, night_stock: 5 }, true);
    await day.save('midday', { stock_received: 10, stock_3pm_received: 4, route_return: 2, night_stock: 6 }, true);
    await day.save('evening', { stock_received: 8, night_stock: 3 }, true);
  });

  test('Aggregated Sales: each shift\'s sales, the day\'s totals and the product row', async ({ day, run, adminPage }) => {
    const agg = new AggregatedPage(adminPage);
    // Reload and re-read until the figures show: one slow or stale first load must not fail the journey.
    await expect(async () => {
      await agg.open(day.date);
      await expect(agg.shiftTile(day.shifts.morning.name)).toContainText(run.sales!.username, { timeout: 5_000 });
      await expect(agg.shiftTile(day.shifts.morning.name)).toContainText('₹225.00', { timeout: 5_000 });
      await expect(agg.shiftTile(day.shifts.midday.name)).toContainText(day.midday.username, { timeout: 5_000 });
      await expect(agg.shiftTile(day.shifts.midday.name)).toContainText('₹225.00', { timeout: 5_000 });
      await expect(agg.shiftTile(day.shifts.evening.name)).toContainText('₹165.00', { timeout: 5_000 });
      await expect(agg.totalSales()).toHaveText('₹615.00', { timeout: 5_000 });
      await expect(agg.totalProfit()).toHaveText('₹205.00', { timeout: 5_000 });
    }).toPass({ timeout: 90_000 });

    expect(await agg.row(day.product.name)).toMatchObject({
      'TOTAL STOCK RECEIVED': '44.00',
      'SOLD QTY': '41.00',
      'REMAINING STOCK': '3.00',
      'PRICE (₹)': '15.00',
      'SALES (₹)': '₹615.00',
      'PROFIT (₹)': '₹205.00',
    });
  });

  test('the Dashboard link opens Reports on the chosen day', async ({ day, adminPage }) => {
    await adminPage.goto(`/reports?date=${day.date}`);
    await expect(adminPage.getByLabel('From date')).toHaveValue(day.date);
    await expect(adminPage.getByLabel('To date')).toHaveValue(day.date);
    await expect(adminPage.locator('.no-print').getByText(day.product.name)).toBeVisible();
  });

  test('Sales Breakdown narrows the day to one salesperson', async ({ day, adminPage }) => {
    const breakdown = new BreakdownPage(adminPage);
    await breakdown.openFor(day.date, day.midday.username);
    await expect(adminPage.getByRole('heading', { name: `${day.midday.username} — Day Grand Total` })).toBeVisible();
    await expect(breakdown.totalSales()).toHaveText('₹225.00');
    await expect(breakdown.totalProfit()).toHaveText('₹75.00');

    const evening = breakdown.common.response('GET', `/api/inventory/daily/${day.date}/aggregate?`);
    await adminPage.getByLabel('Salesperson').selectOption({ label: day.evening.username });
    await evening;
    await expect(breakdown.totalSales()).toHaveText('₹165.00');
  });

  test('Counter Sales Report for the day and for a range around it', async ({ day, adminPage }) => {
    const reports = new ReportsPage(adminPage);
    await reports.open();
    await reports.range(day.date, day.date);

    await expect(reports.totalSales('Period Summary')).toHaveText('₹615.00');
    await expect(reports.totalProfit('Period Summary')).toHaveText('₹205.00');
    expect(await reports.row(day.product.name)).toMatchObject({
      'SOLD QTY': '41.00',
      'PRICE (₹)': '15.00',
      'SALES (₹)': '₹615.00',
      'PROFIT (₹)': '₹205.00',
    });

    // The day before had nothing, so a two-day range adds up to the same money.
    await reports.range(addDays(day.date, -1), day.date);
    await expect(reports.summary('Period Summary')).toContainText('2 days');
    await expect(reports.totalSales('Period Summary')).toHaveText('₹615.00');
  });

  test('Salesperson Report shows one person\'s share of the day', async ({ day, adminPage }) => {
    const reports = new ReportsPage(adminPage);
    await reports.open();
    await reports.tab('Salesperson Report');
    await reports.range(day.date, day.date);
    await reports.salesperson(day.evening.username);

    const title = `${day.evening.username} — Summary`;
    await expect(reports.totalSales(title)).toHaveText('₹165.00');
    await expect(reports.totalProfit(title)).toHaveText('₹55.00');
    expect(await reports.row(day.product.name)).toMatchObject({ 'SOLD QTY': '11.00', 'SALES (₹)': '₹165.00' });
  });

  test('Dashboard: the admin sees the day\'s sales and profit, a salesperson only their own sales', async ({ day, adminPage }) => {
    const dash = new DashboardPage(adminPage);
    await dash.open(day.date);
    await expect(dash.card('Total Sales')).toHaveText('₹615');
    await expect(dash.card('Daily Profit')).toHaveText('₹205');
    await expect(dash.card('Top Product')).toHaveText(day.product.name);

    const salesDash = new DashboardPage(await day.open('morning'));
    await salesDash.open(day.date);
    await expect(salesDash.card('Total Sales')).toHaveText('₹225');
    await expect(salesDash.page.getByText('Daily Profit')).toHaveCount(0);
  });
});
