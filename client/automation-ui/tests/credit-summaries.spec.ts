import { expect, type Locator, type Page } from '@playwright/test';
import { test as t } from '../src/fixtures';
import { escapeRe } from '../src/pages/ledger';
import { istDate } from '../src/dates';

/** Finds a customer's row in a paged summary table, moving through the pages (other customers may come first). */
async function rowAcrossPages(page: Page, name: string) {
  const row = page.getByRole('row').filter({ hasText: new RegExp(escapeRe(name)) });
  for (let i = 0; i < 40; i++) {
    if (await row.count()) return row;
    const next = page.getByRole('button', { name: 'Next →' });
    if (!(await next.count()) || (await next.isDisabled())) break;
    await next.click();
    await page.waitForLoadState('networkidle');
  }
  return row;
}

const rupees = (text: string) => Number(text.replace(/[₹,]/g, '').replace('−', '-'));

/** The money shown under Credit given, Collected / Recovered and Balance in a tile or a set of cards. */
const figure = async (box: Locator, label: string) => rupees(await box.locator('p', { hasText: new RegExp(`^${label}$`) }).locator('xpath=following-sibling::p[1]').innerText());

// Daily Summary (admin and salesperson) and Aggregated Credit: one day's credit and recovery per customer.
t.describe('Credit summaries', () => {
  t('the admin Daily Summary lists today\'s credit, recovery and what the customer owes; the views narrow the columns', async ({ adminPage, make }) => {
    const customer = await make.customer();
    const product = await make.product({ unit: 'Packets' });
    await make.entry(customer.id, { type: 'CREDIT_GIVEN', amount: 500, products: [{ product_id: product.id, quantity: 4 }] });
    await make.entry(customer.id, { type: 'PAYMENT', amount: 150, payment_mode: 'UPI' });
    const page = adminPage;
    await page.goto('/customers');
    await page.getByRole('link', { name: 'Daily Summary' }).click();
    await expect(page).toHaveURL(/\/customers\/daily-summary$/);
    await expect(page.getByRole('columnheader', { name: 'Credit given today' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Owes till now' })).toBeVisible();

    let row = await rowAcrossPages(page, customer.name);
    await expect(row.getByRole('cell')).toHaveText([new RegExp(escapeRe(customer.name)), '₹500.00', '₹150.00', '₹350.00', '']);

    await page.getByRole('group', { name: 'Summary view' }).getByRole('button', { name: 'Credit given' }).click();
    await expect(page.getByRole('columnheader', { name: 'Products' })).toBeVisible();
    row = await rowAcrossPages(page, customer.name);
    await expect(row).toContainText(`${product.name} × 4 Packets`);

    await page.getByRole('group', { name: 'Summary view' }).getByRole('button', { name: 'Recovered' }).click();
    await expect(page.getByRole('columnheader', { name: 'Mode' })).toBeVisible();
    row = await rowAcrossPages(page, customer.name);
    await expect(row).toContainText('UPI');

    // The ledger icon opens that customer.
    await row.getByRole('link', { name: `Open ledger for ${customer.name}` }).click();
    await expect(page).toHaveURL(new RegExp(`/customers/${customer.id}$`));
  });

  t('a past day is named in the headings, and a day with no activity says so', async ({ adminPage }) => {
    const page = adminPage;
    const quiet = istDate(-(3650 + Math.floor(Math.random() * 30000)));
    await page.goto('/customers/daily-summary');
    await page.getByLabel('Date').fill(quiet);
    await expect(page.getByRole('columnheader', { name: /^Credit given on / })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: /^Owes till / })).toBeVisible();
    await expect(page.getByText('No credit given or payments received on this day')).toBeVisible();
    await page.getByRole('button', { name: 'Today' }).click();
    await expect(page.getByRole('columnheader', { name: 'Credit given today' })).toBeVisible();
  });

  t('Aggregated Credit splits a customer\'s day by who recorded it, with a search that keeps the day totals', async ({ adminPage, salesApi, make, run }) => {
    const customer = await make.customer();
    await make.entry(customer.id, { type: 'CREDIT_GIVEN', amount: 400 });
    await salesApi.must('POST', `/api/sales-credit/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 250 });
    await salesApi.must('POST', `/api/sales-credit/customers/${customer.id}/entries`, { type: 'PAYMENT', amount: 100, payment_mode: 'CASH' });
    const page = adminPage;
    await page.goto('/');
    await page.getByRole('navigation').getByRole('link', { name: 'Aggregated Credit' }).click();
    await expect(page).toHaveURL(/\/customers\/daily-summary\/salespersons$/);

    const tile = page.getByTestId(`tile-${run.sales!.id}`);
    await expect(tile).toContainText(run.sales!.username);
    const total = page.getByTestId('tile-total');
    // Balance = credit given − collected, on the person's tile and in the day's total.
    for (const box of [tile, total]) {
      expect(await figure(box, 'Balance')).toBeCloseTo((await figure(box, 'Credit given')) - (await figure(box, 'Collected')), 2);
    }
    const totalBefore = await total.textContent();

    await page.getByLabel('Search customers').fill(customer.name);
    await expect(page.getByText('1 of')).toBeVisible();
    const table = page.getByRole('table', { name: 'Credit by customer and salesperson' });
    const header = (await table.locator('thead tr').first().locator('th').allTextContents()).map((s) => s.trim());
    const people = header.slice(1, header.indexOf('Total')); // one column pair per person, then Total
    const row = table.locator('tbody tr').filter({ hasText: customer.name });
    // First cell is the customer; then a Credit / Collected pair per person, the Total pair and Owes till. Each money cell
    // may carry products or payment modes after the amount.
    const amount = (s: string) => s.match(/₹[\d,]+\.\d\d|—/)?.[0] ?? s.trim();
    const cells = (await row.locator('td').allTextContents()).slice(1).map(amount);
    const pair = (who: string) => {
      const at = people.findIndex((p) => p.startsWith(who));
      expect(at, `a column for ${who} in ${JSON.stringify(people)}`).toBeGreaterThanOrEqual(0);
      return cells.slice(at * 2, at * 2 + 2);
    };
    expect(pair(run.sales!.username)).toEqual(['₹250.00', '₹100.00']);
    expect(pair('Admin')).toEqual(['₹400.00', '—']); // the admin collected nothing
    expect(cells.slice(people.length * 2, people.length * 2 + 3)).toEqual(['₹650.00', '₹100.00', '₹550.00']);
    // Searching filters rows only: the day totals stay.
    await expect(total).toHaveText(totalBefore!);
    await page.getByRole('button', { name: 'Clear search' }).click();
    await expect(page.getByLabel('Search customers')).toHaveValue('');
  });

  t('a salesperson\'s Daily Summary shows only what they recorded, with who added it and no ledger links', async ({ salesPage, salesApi, make }) => {
    const mine = await make.customer();
    const others = await make.customer();
    await salesApi.must('POST', `/api/sales-credit/customers/${mine.id}/entries`, { type: 'CREDIT_GIVEN', amount: 90 });
    await make.entry(others.id, { type: 'CREDIT_GIVEN', amount: 33 });
    const page = salesPage;
    await page.goto('/sales-credit');
    await page.getByRole('link', { name: 'Daily Summary' }).click();
    await expect(page).toHaveURL(/\/sales-credit\/daily-summary$/);
    const row = await rowAcrossPages(page, mine.name);
    await expect(row).toContainText('₹90.00');
    await expect(page.getByText('Your outstanding')).toBeVisible();
    await expect(row.getByRole('link')).toHaveCount(0);
    expect(await (await rowAcrossPages(page, others.name)).count()).toBe(0);
  });
  t('My Credit Report shows the salesperson\'s own month so far: credit given, recovered and their entries only', async ({ salesPage, salesApi, make, run }) => {
    const customer = await make.customer();
    await make.entry(customer.id, { type: 'CREDIT_GIVEN', amount: 900 }); // the admin's — must not appear
    await salesApi.must('POST', `/api/sales-credit/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 250, note: 'E2E hotel order' });
    await salesApi.must('POST', `/api/sales-credit/customers/${customer.id}/entries`, { type: 'PAYMENT', amount: 100, payment_mode: 'UPI' });
    const page = salesPage;
    await page.goto('/sales-credit');
    await page.getByRole('navigation').getByRole('link', { name: 'My Credit Report' }).click();
    await expect(page).toHaveURL(/\/sales-credit\/report$/);
    // The mobile top bar repeats the page title, so look in the page body only.
    await expect(page.getByRole('main').getByRole('heading', { name: 'My Credit Report' })).toBeVisible();

    // From the 1st of this month to today, with no "Added by" choice (it is always them).
    await expect(page.getByLabel('From date')).toHaveValue(`${istDate().slice(0, 7)}-01`);
    await expect(page.getByLabel('To date')).toHaveValue(istDate());
    await expect(page.getByLabel('Added by:')).toHaveCount(0);
    await expect(page.getByText('Your entries')).toBeVisible();
    await expect(page.getByText('Balance', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Credit given', { exact: true }).first()).toBeVisible();

    const rows = page.getByRole('row').filter({ hasText: new RegExp(escapeRe(customer.name)) });
    await expect(rows).toHaveCount(2); // the admin's ₹900 credit is not theirs
    await expect(rows.filter({ hasText: 'E2E hotel order' })).toContainText('+₹250.00');
    await expect(rows.filter({ hasText: 'UPI' })).toContainText('−₹100.00');
    await expect(page.getByText('₹900.00')).toHaveCount(0);
    void run;
  });

  t('My Credit Report is for salespersons only', async ({ adminPage }) => {
    await adminPage.goto('/sales-credit/report');
    await expect(adminPage).not.toHaveURL(/sales-credit/);
    await expect(adminPage.getByRole('navigation').getByRole('link', { name: 'My Credit Report' })).toHaveCount(0);
  });

  t('the admin Customer Credit Report opens on today, totals each salesperson and filters to one on click', async ({ adminPage, salesApi, make, run }) => {
    const customer = await make.customer();
    await make.entry(customer.id, { type: 'CREDIT_GIVEN', amount: 300 });
    await salesApi.must('POST', `/api/sales-credit/customers/${customer.id}/entries`, { type: 'CREDIT_GIVEN', amount: 120, note: 'E2E sales credit' });
    await salesApi.must('POST', `/api/sales-credit/customers/${customer.id}/entries`, { type: 'PAYMENT', amount: 60, payment_mode: 'CASH' });
    const page = adminPage;
    await page.goto('/reports');
    await page.getByRole('button', { name: 'Customer Credit Report' }).click();
    await expect(page.getByLabel('From date')).toHaveValue(istDate());
    await expect(page.getByLabel('To date')).toHaveValue(istDate());

    const summary = page.getByRole('table', { name: 'Credit by salesperson' });
    const mine = summary.getByRole('row').filter({ hasText: run.sales!.username });
    await expect(mine).toHaveCount(1);
    await expect(summary.getByRole('columnheader', { name: 'Balance' })).toBeVisible();
    await expect(summary.getByRole('columnheader', { name: 'Entries' })).toHaveCount(0);
    await mine.getByRole('button', { name: run.sales!.username }).click();
    await expect(page.getByLabel('Added by:')).toHaveText(new RegExp(run.sales!.username));
    await expect(summary).toHaveCount(0); // one person: the cards replace the table
    await expect(page.getByRole('heading', { name: run.sales!.username, exact: true })).toBeVisible();
    const cards = page.getByRole('main');
    expect(await figure(cards, 'Balance')).toBeCloseTo((await figure(cards, 'Credit given')) - (await figure(cards, 'Recovered')), 2);
    const entries = page.getByRole('row').filter({ hasText: new RegExp(escapeRe(customer.name)) });
    await expect(entries.filter({ hasText: 'E2E sales credit' })).toContainText('+₹120.00');
    await expect(entries.filter({ hasText: '₹300.00' })).toHaveCount(0); // the admin's own credit is filtered out
  });
});


void expect;

t.describe('Customer statement', () => {
  t('the statement lists each product with its quantity, the payment and the closing balance, and fits a printed page', async ({ adminPage: page, make }) => {
    const customer = await make.customer();
    const product = await make.product({ unit: 'Packets' });
    await make.entry(customer.id, { type: 'CREDIT_GIVEN', amount: 300, products: [{ product_id: product.id, quantity: 4 }] });
    await make.entry(customer.id, { type: 'PAYMENT', amount: 100, payment_mode: 'UPI' });

    await page.goto('/reports');
    await page.getByRole('button', { name: 'Customer Statement' }).click();
    await page.getByLabel('Customer:').selectOption({ label: customer.name });
    await expect(page.getByRole('heading', { name: `Statement — ${customer.name}` })).toBeVisible();

    const table = page.getByRole('table');
    await expect(table.getByRole('columnheader')).toHaveText(['Date', 'Particulars', 'Qty', 'Credit given', 'Received', 'Balance']);
    await expect(table.getByRole('row').filter({ hasText: product.name })).toContainText('4 Packets');
    await expect(table.getByRole('row').filter({ hasText: 'Payment received · UPI' })).toContainText('₹100.00');
    const closing = table.getByRole('row').filter({ hasText: 'Closing balance' });
    await expect(closing).toContainText('₹200.00');

    // Printed on portrait A4 (about 718px of content): no column may be cut off, and the app frame must not clip pages.
    await page.setViewportSize({ width: 718, height: 1000 });
    await page.emulateMedia({ media: 'print' });
    await expect(closing).toBeVisible();
    expect(await table.evaluate((el) => el.getBoundingClientRect().right - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await expect(page.locator('main')).toHaveCSS('overflow', 'visible');
  });
});
