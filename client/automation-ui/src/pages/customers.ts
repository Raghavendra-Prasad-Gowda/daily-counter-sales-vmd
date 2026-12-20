import { expect, type Locator, type Page } from '@playwright/test';
import { escapeRe, LedgerPanel } from './ledger';

/** Admin Customer Credit split view (/customers) — also used for the salesperson's /sales-credit (same list). */
export class CustomersPage {
  readonly list: Locator;
  readonly search: Locator;
  readonly ledger: LedgerPanel;

  constructor(readonly page: Page) {
    this.list = page.getByRole('list', { name: 'Customer list' });
    this.search = page.getByLabel('Search customers');
    this.ledger = new LedgerPanel(page);
  }

  async open(path = '/customers'): Promise<void> {
    await this.page.goto(path);
    await expect(this.page.getByRole('complementary', { name: 'Customers' })).toBeVisible();
  }

  /** The list row (a button) of a customer. */
  item(name: string): Locator {
    return this.list.getByRole('button', { name: new RegExp(`^${escapeRe(name)}`) });
  }

  /** Searches for the customer and opens their ledger on the right. */
  async openCustomer(name: string): Promise<void> {
    await this.search.fill(name);
    await this.item(name).click();
    await expect(this.item(name)).toHaveAttribute('aria-current', 'true');
    await expect(this.page.getByRole('heading', { level: 2, name: new RegExp(escapeRe(name)) })).toBeVisible();
  }

  chip(name: 'All' | 'Pending' | 'Cleared' | 'Advance' | "Today's Credit" | "Today's Recovery"): Locator {
    return this.page.getByRole('group', { name: 'Filter by balance' }).getByRole('button', { name, exact: true });
  }
}
