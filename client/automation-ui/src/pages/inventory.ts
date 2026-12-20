import { expect, type Locator, type Page } from '@playwright/test';
import { Common } from './common';

/** One product's cells on the stock sheet, in on-screen order for the given shift. */
export interface SheetRow {
  opening: string;
  total: string;
  sold: string;
  price: string;
  sales: string;
}

/** The Daily Sales Counter (`/inventory`): date picker, day / shift locks and the stock entry sheet. */
export class InventoryPage {
  readonly common: Common;
  readonly date: Locator;

  constructor(readonly page: Page) {
    this.common = new Common(page);
    this.date = page.getByLabel('Select date');
  }

  /**
   * Picks a date. With `sheet` (a salesperson's view) it waits for that day's stock sheet and shows every category
   * (all but the first start collapsed); the admin's view has only the lock controls.
   */
  async open(date: string, { sheet = true } = {}): Promise<void> {
    if (!this.page.url().includes('/inventory')) await this.page.goto('/inventory');
    await expect(this.date).toBeVisible();
    const loaded = sheet ? this.common.response('GET', new RegExp(`/api/inventory/daily/${date}$`)) : null;
    await this.date.fill(date);
    await expect(this.date).toHaveValue(date);
    if (loaded) {
      await loaded;
      await this.expandAll();
    }
  }

  async expandAll(): Promise<void> {
    await this.page.getByRole('button', { name: 'Expand All' }).first().click();
  }

  /** The sheet row of a product (the sheet shows the product's type, which the fixtures set to its name). */
  row(product: string): Locator {
    return this.page.getByRole('row').filter({ has: this.page.getByLabel(`Stock remaining for ${product}`) });
  }

  received(product: string): Locator {
    return this.page.getByLabel(`Stock received for ${product}`);
  }

  pm3(product: string): Locator {
    return this.page.getByLabel(`3 PM stock for ${product}`);
  }

  routeReturn(product: string): Locator {
    return this.page.getByLabel(`Route return for ${product}`);
  }

  remaining(product: string): Locator {
    return this.page.getByLabel(`Stock remaining for ${product}`);
  }

  /** Reads opening / total / sold / price / sales from the row; inputs are skipped. */
  async cells(product: string): Promise<SheetRow> {
    const cells = this.row(product).getByRole('cell');
    const texts: string[] = [];
    for (let i = 0, n = await cells.count(); i < n; i++) {
      const cell = cells.nth(i);
      if (await cell.locator('input').count()) continue;
      texts.push((await cell.innerText()).trim());
    }
    // [product, opening, total, sold, price, sales]
    const [, opening, total, sold, price, sales] = texts;
    return { opening, total, sold, price, sales };
  }

  /** The "My Shift Sales" total (₹ sign removed by the app). */
  shiftSales(): Locator {
    return this.page.getByText('My Shift Sales').locator('xpath=following-sibling::p[1]');
  }

  saveButton(): Locator {
    return this.page.getByRole('button', { name: 'Save', exact: true }).first();
  }

  finalizeButton(): Locator {
    return this.page.getByRole('button', { name: 'Finalize & Submit' }).first();
  }

  /** Save → "Save Entries?" → Yes, Save, and waits for the POST. */
  async save(): Promise<void> {
    await this.saveButton().click();
    const saved = this.common.response('POST', '/api/inventory/daily');
    await this.common.confirm('Save Entries?', 'Yes, Save');
    expect((await saved).status()).toBe(200);
  }

  async finalize(): Promise<void> {
    await this.finalizeButton().click();
    await this.common.confirm('Finalize & Submit Shift?', 'Yes, Finalize & Submit');
  }

  /** The green "Done!" overlay of the stock form: asserts its message and closes it. */
  async expectDone(message: string | RegExp): Promise<void> {
    const overlay = this.page.locator('div.fixed.inset-0').filter({ has: this.page.getByRole('heading', { name: 'Done!' }) });
    await expect(overlay).toContainText(message);
    await overlay.getByRole('button', { name: 'OK' }).click();
    await expect(overlay).toBeHidden();
  }

  /** Admin: the day lock toggle. */
  dayLockButton(): Locator {
    return this.page.getByRole('button', { name: /^(Lock|Unlock) Day$/ });
  }

  /** Admin: a shift card's lock toggle for one scope. */
  shiftLock(scope: 'Stock entries' | 'Customer credit', shift: string, action: 'Lock' | 'Unlock'): Locator {
    return this.page.getByRole('button', { name: `${action} ${scope} for ${shift}`, exact: true });
  }
}
