import { expect, type Locator, type Page } from '@playwright/test';

/** Pieces every screen shares: the confirmation dialog, the success / error overlays and the sidebar. */
export class Common {
  constructor(readonly page: Page) {}

  /** The open confirmation dialog (title + message + Cancel / confirm button). */
  dialog(title: string | RegExp): Locator {
    return this.page.locator('div.fixed.inset-0').filter({ has: this.page.getByRole('heading', { name: title }) }).last();
  }

  /** Confirms the dialog with the given title by pressing its confirm button. */
  async confirm(title: string | RegExp, button: string | RegExp): Promise<void> {
    const dialog = this.dialog(title);
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: button, exact: typeof button === 'string' }).click();
  }

  async cancel(title: string | RegExp): Promise<void> {
    await this.dialog(title).getByRole('button', { name: 'Cancel', exact: true }).click();
  }

  /** The green "Success!" overlay: asserts its message and closes it. */
  async expectSuccess(message: string | RegExp): Promise<void> {
    const overlay = this.page.locator('div.fixed.inset-0').filter({ has: this.page.getByRole('heading', { name: 'Success!' }) });
    await expect(overlay).toContainText(message);
    await overlay.getByRole('button', { name: 'OK' }).click();
    await expect(overlay).toBeHidden();
  }

  /** The red "Something went wrong" overlay: asserts its message and closes it. */
  async expectError(message: string | RegExp): Promise<void> {
    const overlay = this.page.locator('div.fixed.inset-0').filter({ has: this.page.getByRole('heading', { name: 'Something went wrong' }) });
    await expect(overlay).toContainText(message);
    await overlay.getByRole('button', { name: 'OK' }).click();
    await expect(overlay).toBeHidden();
  }

  nav(): Locator {
    return this.page.getByRole('complementary').getByRole('navigation');
  }

  /** Answers to a request the page makes, set up before the action that triggers it. */
  response(method: string, path: RegExp | string): Promise<import('@playwright/test').Response> {
    return this.page.waitForResponse((r) => r.request().method() === method && (typeof path === 'string' ? r.url().includes(path) : path.test(r.url())));
  }
}

/**
 * The first input / select / textarea after a <label> whose text starts with this (many forms have labels without
 * htmlFor, and some put the input inside a wrapper).
 */
export function field(scope: Locator | Page, label: string): Locator {
  return scope.locator(
    `xpath=.//label[starts-with(normalize-space(), "${label}")]/following::*[self::input or self::select or self::textarea][1]`,
  );
}

/** A modal form, found by its heading. */
export function modal(page: Page, heading: string | RegExp): Locator {
  return page.locator('div.fixed.inset-0').filter({ has: page.getByRole('heading', { name: heading }) }).last();
}

/** The table row holding this exact cell text. */
export function row(scope: Locator | Page, cellText: string): Locator {
  return scope.getByRole('row').filter({ has: scope.getByRole('cell', { name: cellText, exact: true }) });
}
