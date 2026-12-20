import { expect, type Locator, type Page } from '@playwright/test';
import { field, modal } from './common';

export const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** One customer's ledger panel: balance header, Record Payment / Add Credit and the history table. */
export class LedgerPanel {
  readonly root: Locator;
  readonly table: Locator;

  constructor(readonly page: Page) {
    this.root = page.getByRole('region', { name: 'Customer ledger' }).or(page.getByRole('main')).first();
    this.table = page.getByLabel('Ledger entries');
  }

  /** "Balance owed" / "Advance held" and the amount under it. */
  async expectBalance(label: 'Balance owed' | 'Advance held', amount: string): Promise<void> {
    const box = this.page.getByText(label, { exact: true }).locator('xpath=..');
    await expect(box).toContainText(amount);
  }

  /** History rows, newest first (the header row is not included). */
  rows(): Locator {
    return this.table.locator('tbody tr');
  }

  /** The cells of one history row as text: [date, type, products, note, added by, amount, balance, action]. */
  row(index: number): Locator {
    return this.rows().nth(index).locator('td');
  }

  form(title: string | RegExp): Locator {
    return modal(this.page, title);
  }

  amount(form: Locator): Locator {
    return field(form, 'Amount');
  }

  /** Opens Record Payment, fills it and saves. */
  async recordPayment(amount: string, opts: { mode?: 'Cash' | 'UPI' | 'Bank'; note?: string; date?: string } = {}): Promise<Locator> {
    await this.page.getByRole('button', { name: 'Record Payment' }).click();
    const form = this.form('Record Payment');
    await this.amount(form).fill(amount);
    if (opts.mode) await field(form, 'Payment mode').selectOption({ label: opts.mode });
    if (opts.note) await field(form, 'Note').fill(opts.note);
    if (opts.date) await field(form, 'Date').fill(opts.date);
    return form;
  }

  /** Opens Add Credit and fills it (products as [name, quantity?]). */
  async addCredit(amount: string, opts: { products?: [string, string?][]; note?: string } = {}): Promise<Locator> {
    await this.page.getByRole('button', { name: 'Add Credit' }).click();
    const form = this.form('Add Credit');
    await this.amount(form).fill(amount);
    for (const [name, qty] of opts.products ?? []) await pickProduct(form, name, qty);
    if (opts.note) await field(form, 'Note').fill(opts.note);
    return form;
  }
}

/** Adds a product in the ProductPicker (search, choose, optional quantity). */
export async function pickProduct(form: Locator, name: string, quantity?: string): Promise<void> {
  const search = form.getByPlaceholder('Search and add products');
  await search.fill(name);
  // The suggestion list re-renders on every keystroke and picks on mousedown: fire that once it is there.
  const option = form.getByRole('listitem').filter({ hasText: new RegExp(`^${escapeRe(name)}`) }).first();
  await expect(option).toBeVisible();
  await option.dispatchEvent('mousedown');
  await expect(form.getByLabel(`Quantity of ${name}`)).toBeVisible();
  if (quantity) await form.getByLabel(`Quantity of ${name}`).fill(quantity);
}
