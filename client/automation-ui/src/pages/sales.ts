import { expect, type Locator, type Page } from '@playwright/test';
import { Common } from './common';

/** Cells of a product row, keyed by column heading as displayed. */
async function rowByHeadings(table: Locator, productText: string): Promise<Record<string, string>> {
  // Headings as shown on screen (upper-cased by CSS, line breaks as spaces), e.g. "SOLD QTY".
  const headings = (await table.locator('thead th').allInnerTexts()).map((h) => h.replace(/\s+/g, ' ').trim());
  const row = table.locator('tbody tr').filter({ has: table.page().getByText(productText, { exact: true }) }).first();
  await expect(row).toBeVisible();
  const cells = (await row.locator('td').allTextContents()).map((c) => c.replace(/\s+/g, ' ').trim());
  return Object.fromEntries(headings.map((h, i) => [h, cells[i] ?? '']));
}

/** A labelled figure inside a summary card: the <p> right after the one holding the label. */
function figure(scope: Locator | Page, label: string): Locator {
  return scope.locator(`xpath=.//p[normalize-space()="${label}"]/following-sibling::p[1]`).first();
}

/** Aggregated Sales (`/aggregated`): one day across every shift, with purchase price and profit. */
export class AggregatedPage {
  readonly common: Common;
  constructor(readonly page: Page) {
    this.common = new Common(page);
  }

  async open(date: string): Promise<void> {
    await this.page.goto('/aggregated');
    const loaded = this.common.response('GET', `/api/inventory/daily/${date}/aggregate`);
    await this.page.getByLabel('Select date').fill(date);
    await loaded;
    await this.page.getByRole('button', { name: 'Expand All' }).click();
  }

  grandTotal(): Locator {
    return this.page.locator('div').filter({ has: this.page.getByRole('heading', { name: /Day Grand Total$/ }) }).last();
  }

  /** The grand-total tile of one shift: shift name, who worked it, and its sales. */
  shiftTile(shift: string): Locator {
    return this.grandTotal().locator('div').filter({ has: this.page.locator(`xpath=./p[1][normalize-space()="${shift}"]`) }).last();
  }

  totalSales(): Locator {
    return figure(this.grandTotal(), 'Total Sales');
  }

  totalProfit(): Locator {
    return figure(this.grandTotal(), 'Total Profit');
  }

  row(product: string): Promise<Record<string, string>> {
    return rowByHeadings(this.page.locator('table').first(), product);
  }
}

/** Sales Breakdown (`/breakdown`): the same day per shift, optionally for one salesperson. */
export class BreakdownPage extends AggregatedPage {
  async openFor(date: string, salesperson?: string): Promise<void> {
    await this.page.goto('/breakdown');
    const loaded = this.common.response('GET', `/api/inventory/daily/${date}/aggregate`);
    await this.page.getByLabel('Breakdown date').fill(date);
    await loaded;
    if (salesperson) {
      const filtered = this.common.response('GET', `/api/inventory/daily/${date}/aggregate?`);
      await this.page.getByLabel('Salesperson').selectOption({ label: salesperson });
      await filtered;
    }
  }
}

/** Reports (`/reports`): Counter Sales and Salesperson tabs. */
export class ReportsPage {
  readonly common: Common;
  constructor(readonly page: Page) {
    this.common = new Common(page);
  }

  async open(): Promise<void> {
    await this.page.goto('/reports');
    await expect(this.page.getByRole('main').getByRole('heading', { name: 'Reports', exact: true })).toBeVisible();
  }

  async tab(name: 'Counter Sales Report' | 'Salesperson Report'): Promise<void> {
    await this.page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
  }

  /** Sets From then To (From first, so the picker never swaps them). */
  async range(from: string, to: string): Promise<void> {
    await this.page.getByLabel('From date').fill(from);
    await this.page.getByLabel('To date').fill(to);
    await expect(this.page.getByLabel('From date')).toHaveValue(from);
    await expect(this.page.getByLabel('To date')).toHaveValue(to);
  }

  async salesperson(username: string): Promise<void> {
    await this.page.getByLabel('Salesperson').selectOption({ label: username });
  }

  summary(title: string | RegExp): Locator {
    return this.page.locator('.no-print div').filter({ has: this.page.getByRole('heading', { name: title }) }).last();
  }

  totalSales(title: string | RegExp): Locator {
    return figure(this.summary(title), 'Total Sales');
  }

  totalProfit(title: string | RegExp): Locator {
    return figure(this.summary(title), 'Total Profit');
  }

  /** A product row of the on-screen table (the print copy is ignored). */
  row(product: string): Promise<Record<string, string>> {
    return rowByHeadings(this.page.locator('.no-print table').first(), product);
  }
}

/** Dashboard (`/`): the stat cards for one date. */
export class DashboardPage {
  readonly common: Common;
  constructor(readonly page: Page) {
    this.common = new Common(page);
  }

  async open(date: string): Promise<void> {
    await this.page.goto('/');
    const loaded = this.common.response('GET', `/api/reports/daily/${date}`);
    await this.page.getByLabel('Sales overview date').fill(date);
    await loaded;
  }

  /** A stat card's value. */
  card(title: 'Total Sales' | 'Daily Profit' | 'Total Products' | 'Top Product'): Locator {
    return figure(this.page.getByRole('main'), title);
  }
}
