import crypto from 'node:crypto';
import { test, expect, openDay } from '../src/fixtures';
import { Common, field } from '../src/pages/common';
import { CustomersPage } from '../src/pages/customers';
import { istDate } from '../src/dates';

// The salesperson's Customer Credit page (/sales-credit): read every customer, record credit and payments, correct their own open entries.
test.describe('Salesperson customer credit', () => {
  test('a salesperson records a credit and a payment; can correct them, and the admin sees who added them', async ({ salesPage, adminPage, make, run }) => {
    const customer = await make.customer();
    const product = await make.product({ unit: 'Packets' });
    const page = salesPage;
    const customers = new CustomersPage(page);
    await customers.open('/sales-credit');
    await expect(page.getByText('Select a customer')).toBeVisible();
    await customers.openCustomer(customer.name);
    await expect(page.getByRole('link', { name: customer.mobile })).toHaveAttribute('href', `tel:${customer.mobile}`);

    const credit = await customers.ledger.addCredit('480', { products: [[product.name, '12']], note: 'Hotel order' });
    await credit.getByRole('button', { name: 'Save' }).click();
    await new Common(page).expectSuccess('Credit recorded');

    await page.getByRole('button', { name: 'Record Payment' }).click();
    const payment = customers.ledger.form('Record Payment');
    await expect(payment.getByRole('button', { name: 'Full amount ₹480.00' })).toBeVisible();
    await customers.ledger.amount(payment).fill('200');
    await field(payment, 'Payment mode').selectOption({ label: 'Cash' });
    await payment.getByRole('button', { name: 'Save' }).click();
    await new Common(page).expectSuccess('Payment recorded');

    await page.reload();
    await customers.openCustomer(customer.name);
    await expect(page.getByTestId('balance')).toHaveText('₹280.00');
    await expect(customers.item(customer.name)).toContainText('₹280.00');
    await expect(customers.ledger.row(0).nth(5)).toHaveText('−₹200.00');
    await expect(customers.ledger.row(1).nth(2)).toHaveText(`${product.name} × 12 Packets`);
    await expect(customers.ledger.row(1).nth(4)).toHaveText(run.sales!.username);
    // Their own entries of today can be corrected.
    await expect(page.getByRole('button', { name: 'Edit entry' })).toHaveCount(2);
    await page.getByRole('button', { name: 'Edit entry' }).first().click();
    const edit = customers.ledger.form('Edit Payment');
    await customers.ledger.amount(edit).fill('220');
    await edit.getByRole('button', { name: 'Save' }).click();
    await new Common(page).expectSuccess('Entry updated');
    await expect(page.getByTestId('balance')).toHaveText('₹260.00');
    await page.getByRole('button', { name: 'Delete entry' }).first().click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await new Common(page).expectSuccess('Entry deleted');
    await expect(page.getByTestId('balance')).toHaveText('₹480.00');
    await expect(page.getByRole('button', { name: 'Add Customer' })).toHaveCount(0);

    // The admin sees the same two entries, credited to the salesperson.
    const admin = new CustomersPage(adminPage);
    await admin.open();
    await admin.openCustomer(customer.name);
    await admin.ledger.expectBalance('Balance owed', '₹480.00');
    await expect(admin.ledger.row(0).nth(4)).toHaveText(run.sales!.username);
  });

  test('a salesperson collecting more than is owed is told the extra becomes an advance', async ({ salesPage, make }) => {
    const customer = await make.customer();
    await make.entry(customer.id, { type: 'CREDIT_GIVEN', amount: 700 });
    const customers = new CustomersPage(salesPage);
    await customers.open('/sales-credit');
    await customers.openCustomer(customer.name);
    const form = await customers.ledger.recordPayment('1000', { mode: 'UPI' });
    await expect(form.getByText('₹300.00 is more than the ₹700.00 owed. The extra ₹300.00 will be saved as advance.')).toBeVisible();
    await form.getByRole('button', { name: 'Save' }).click();
    await new Common(salesPage).expectSuccess('Payment recorded');
    await expect(salesPage.getByText('Advance held', { exact: false }).first()).toBeVisible();
    await expect(salesPage.getByTestId('balance')).toHaveText('Adv ₹300.00');
  });

  test('a locked earlier date blocks saving in the form; an open earlier date saves', async ({ salesPage, adminApi, make, onCleanup }) => {
    const customer = await make.customer();
    // Two far-past dates nobody works on. Past days are auto-locked, so the admin opens one of them.
    const locked = istDate(-(3650 + crypto.randomInt(0, 33000)));
    const open = istDate(-(3650 + crypto.randomInt(0, 33000)));
    test.skip(locked === open, 'picked the same date twice');
    await adminApi.must('POST', `/api/inventory/lock/${locked}`);
    await openDay(adminApi, open);
    onCleanup(() => adminApi.del(`/api/inventory/lock/${locked}`));

    const page = salesPage;
    const customers = new CustomersPage(page);
    await customers.open('/sales-credit');
    await customers.openCustomer(customer.name);
    const form = await customers.ledger.addCredit('60');
    await expect(form.getByLabel('Date')).toHaveValue(istDate());
    await expect(form.getByLabel('Date')).toHaveAttribute('max', istDate()); // never a future date
    await form.getByLabel('Date').fill(locked);
    await expect(form.getByRole('alert')).toHaveText('This date is locked. Pick another date or contact admin.');
    await expect(form.getByRole('button', { name: 'Save' })).toBeDisabled();

    await form.getByLabel('Date').fill(open);
    await expect(form.getByRole('alert')).toHaveCount(0);
    await form.getByRole('button', { name: 'Save' }).click();
    await new Common(page).expectSuccess('Credit recorded');
    await expect(page.getByTestId('balance')).toHaveText('₹60.00');
  });

  test('a salesperson moves their own entry to another date the admin has opened', async ({ salesPage, adminApi, make }) => {
    const customer = await make.customer();
    const open = istDate(-(3650 + crypto.randomInt(0, 33000)));
    await openDay(adminApi, open);

    const customers = new CustomersPage(salesPage);
    await customers.open('/sales-credit');
    await customers.openCustomer(customer.name);
    const form = await customers.ledger.addCredit('45');
    await form.getByRole('button', { name: 'Save' }).click();
    await new Common(salesPage).expectSuccess('Credit recorded');

    await salesPage.getByRole('button', { name: 'Edit entry' }).click();
    const edit = customers.ledger.form('Edit Credit');
    await edit.getByLabel('Date').fill(open);
    await edit.getByRole('button', { name: 'Save' }).click();
    await new Common(salesPage).expectSuccess('Entry updated');
    const ledger = (await adminApi.must('GET', `/api/customers/${customer.id}/ledger`)) as any;
    expect(String(ledger.entries[0].entry_date).slice(0, 10)).toBe(open);
  });

  test('entries the salesperson cannot edit are shown in bold; their own open entry is not', async ({ salesPage, make }) => {
    const customer = await make.customer();
    await make.entry(customer.id, { type: 'CREDIT_GIVEN', amount: 90 }); // added by the admin: locked for the salesperson

    const customers = new CustomersPage(salesPage);
    await customers.open('/sales-credit');
    await customers.openCustomer(customer.name);
    const form = await customers.ledger.addCredit('30');
    await form.getByRole('button', { name: 'Save' }).click();
    await new Common(salesPage).expectSuccess('Credit recorded');

    const rows = salesPage.getByLabel('Ledger entries').getByRole('row');
    await expect(rows.filter({ hasText: '+₹90.00' })).toHaveCSS('font-weight', '700');
    await expect(rows.filter({ hasText: '+₹30.00' })).toHaveCSS('font-weight', '400');
  });

  test('when the admin locks customer credit for the shift today, the page is read-only @shared-state', async ({ salesPage, adminApi, make, run, onCleanup }) => {
    const customer = await make.customer();
    const today = istDate();
    const before = ((await adminApi.must('GET', `/api/inventory/lock/shift-lock/${today}`)) as any[]).find((l) => l.shift_id === run.sales!.shiftId);
    test.skip(Boolean(before?.credit_locked), "today's credit is already locked for the shift");
    await adminApi.must('POST', `/api/inventory/lock/shift-lock/${today}/${run.sales!.shiftId}?scope=credit`);
    onCleanup(() => adminApi.del(`/api/inventory/lock/shift-lock/${today}/${run.sales!.shiftId}?scope=credit`));

    const customers = new CustomersPage(salesPage);
    await customers.open('/sales-credit');
    await expect(salesPage.getByRole('status').filter({ hasText: 'Customer credit is locked for your shift today.' })).toBeVisible();
    await customers.openCustomer(customer.name);
    await expect(salesPage.getByRole('button', { name: 'Record Payment' })).toBeDisabled();
    await expect(salesPage.getByRole('button', { name: 'Add Credit' })).toBeDisabled();
  });
});

test.describe('Bulk entry', () => {
  test('a salesperson records credit for several customers in one save', async ({ salesPage: page, make }) => {
    const first = await make.customer();
    const second = await make.customer();
    await page.goto('/sales-credit');
    await page.getByRole('link', { name: 'Bulk Entry' }).click();

    const search = page.getByLabel('Search customer to add');
    await search.click();
    await expect(page.getByRole('list', { name: 'Customers to add' })).toHaveCount(0); // nothing is listed until searched
    for (const customer of [first, second]) {
      await search.fill(customer.name);
      await page.getByRole('list', { name: 'Customers to add' }).getByRole('button', { name: new RegExp(customer.name) }).click();
    }
    await page.getByRole('textbox', { name: `Amount for ${first.name}` }).fill('120');
    await expect(page.getByRole('button', { name: 'Review' })).toBeDisabled();
    await page.getByRole('textbox', { name: `Amount for ${second.name}` }).fill('80');
    await page.getByRole('button', { name: 'Review' }).click();
    await page.getByRole('button', { name: 'Save all ₹200.00' }).click();
    await expect(page.getByRole('heading', { name: '2 credits saved' })).toBeVisible();

    const customers = new CustomersPage(page);
    await customers.open('/sales-credit');
    await customers.openCustomer(first.name);
    await expect(page.getByTestId('balance')).toHaveText('₹120.00');
    await customers.openCustomer(second.name);
    await expect(page.getByTestId('balance')).toHaveText('₹80.00');
  });
});

test.describe('Bulk entry: items, recovery and long lists', () => {
  test('an admin adds products in the items panel; the Review bar stays on screen', async ({ adminPage: page, adminApi, make }) => {
    const first = await make.customer();
    const second = await make.customer();
    const third = await make.customer();
    const product = await make.product({ unit: 'Packets' });
    const category = await make.category();
    const branded = await make.product({ unit: 'Packets', category_id: category.id });
    await page.setViewportSize({ width: 820, height: 520 }); // short enough that three rows overflow
    await page.goto('/customers/bulk');

    const search = page.getByLabel('Search customer to add');
    for (const customer of [first, second, third]) {
      await search.fill(customer.name);
      await page.getByRole('list', { name: 'Customers to add' }).getByRole('button', { name: new RegExp(customer.name) }).click();
    }
    // Without scrolling: the bar is pinned to the bottom of the screen, not left at the end of the list.
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.getByRole('button', { name: 'Review' })).toBeInViewport();

    await page.getByRole('listitem', { name: first.name }).getByRole('button', { name: '+ Items' }).click();
    const panel = page.getByRole('dialog', { name: `Items for ${first.name}` });
    await panel.getByLabel('Search product to add').fill(product.name);
    await panel.getByRole('button', { name: `Add ${product.name}` }).click();
    // After a search add the product stays in view under its brand, its quantity selected.
    await expect(panel.getByRole('textbox', { name: `Quantity of ${product.name}` })).toBeFocused();
    await panel.getByRole('button', { name: `More ${product.name}` }).click();
    await expect(panel.getByRole('textbox', { name: `Quantity of ${product.name}` })).toHaveValue('2');
    // Picked by brand, without searching.
    await panel.getByRole('group', { name: 'Brands' }).getByRole('button', { name: category.name }).click();
    await panel.getByRole('button', { name: `Add ${branded.name}` }).click();
    await expect(panel.getByRole('textbox', { name: `Quantity of ${branded.name}` })).toHaveValue('1');
    await panel.getByRole('button', { name: /^Added \(2\)/ }).click();
    await expect(panel.getByRole('list', { name: 'Added products' }).getByRole('listitem')).toHaveCount(2);
    await panel.getByRole('button', { name: 'Done' }).click();

    for (const [i, customer] of [first, second, third].entries()) {
      await page.getByRole('textbox', { name: `Amount for ${customer.name}` }).fill(String(100 + i));
    }
    await page.getByRole('button', { name: 'Review' }).click();
    await page.getByRole('button', { name: 'Save all ₹303.00' }).click();
    await expect(page.getByRole('heading', { name: '3 credits saved' })).toBeVisible();

    const ledger = await adminApi.must('GET', `/api/customers/${first.id}/ledger`);
    expect(ledger.entries[0].products).toHaveLength(2);
    expect(ledger.entries[0].products).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: product.name, quantity: 2 }),
      expect.objectContaining({ name: branded.name, quantity: 1 }),
    ]));
  });

  test('a salesperson records recovery in bulk: Full clears one, an extra amount becomes an advance', async ({ salesPage: page, salesApi, make }) => {
    const owes = await make.customer();
    const extra = await make.customer();
    await make.entry(owes.id, { type: 'CREDIT_GIVEN', amount: 250 });
    await make.entry(extra.id, { type: 'CREDIT_GIVEN', amount: 100 });
    await page.goto('/sales-credit/bulk');
    await page.getByRole('button', { name: 'Recovery' }).click();

    const search = page.getByLabel('Search customer to add');
    for (const customer of [owes, extra]) {
      await search.fill(customer.name);
      await page.getByRole('list', { name: 'Customers to add' }).getByRole('button', { name: new RegExp(customer.name) }).click();
    }
    await page.getByRole('button', { name: `Full amount for ${owes.name}` }).click();
    await page.getByRole('textbox', { name: `Amount for ${extra.name}` }).fill('130');
    await page.getByRole('button', { name: 'Review' }).click();
    await page.getByRole('button', { name: 'Save all ₹380.00' }).click();
    await expect(page.getByRole('heading', { name: /2 .* saved/ })).toBeVisible();

    const balance = async (id: number) => (await salesApi.must('GET', `/api/sales-credit/customers/${id}/ledger`)).balance;
    expect(await balance(owes.id)).toBe(0);
    expect(await balance(extra.id)).toBe(-30);
  });
});
