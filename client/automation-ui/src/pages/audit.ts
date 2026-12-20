import { expect, type Locator, type Page } from '@playwright/test';
import { Common, field } from './common';

/** Audit Logs (`/audit-logs`, super admin only): filters and the expandable log table. */
export class AuditPage {
  readonly common: Common;
  constructor(readonly page: Page) {
    this.common = new Common(page);
  }

  async open(): Promise<void> {
    await this.page.goto('/audit-logs');
    await expect(this.page.getByRole('main').getByRole('heading', { name: 'Audit Logs' })).toBeVisible();
  }

  /** Picks a filter dropdown option and waits for the reloaded list. */
  async filter(label: 'User' | 'Action' | 'Area', option: string): Promise<void> {
    const loaded = this.common.response('GET', /\/api\/audit-logs\?/);
    await field(this.page, label).selectOption({ label: option });
    await loaded;
  }

  async dates(from: string, to: string): Promise<void> {
    let loaded = this.common.response('GET', /\/api\/audit-logs\?/);
    await field(this.page, 'From Date').fill(from);
    await loaded;
    loaded = this.common.response('GET', /\/api\/audit-logs\?/);
    await field(this.page, 'To Date').fill(to);
    await loaded;
  }

  rows(): Locator {
    return this.page.locator('tbody > tr').filter({ has: this.page.getByRole('button', { name: /^(View ▼|Hide ▲)$/ }) });
  }

  /** Opens a row's Before / After details and returns the detail row under it. */
  async details(row: Locator): Promise<Locator> {
    await row.getByRole('button', { name: 'View ▼' }).click();
    return row.locator('xpath=following-sibling::tr[1]');
  }
}
