import { test, expect } from '../src/fixtures';
import { Common, field } from '../src/pages/common';
import { CustomersPage } from '../src/pages/customers';
import { pickProduct } from '../src/pages/ledger';

// One customer's ledger on the admin split view. Every expected balance is worked out from what the test entered.
test.describe('Customer ledger', () => {
  test('a credit for two products with quantities shows its chips, note and who added it, and raises the balance everywhere', async ({ adminPage, make, run }) => {
    const customer = await make.customer();
    const milk = await make.product({ unit: 'Packets' });
    const curd = await make.product({ unit: 'Kilograms' });
    const page = adminPage;
    const customers = new CustomersPage(page);
    await customers.open();
    await customers.openCustomer(customer.name);

    const form = await customers.ledger.addCredit('700', { products: [[milk.name, '4'], [curd.name, '1.5']], note: 'Weekly supply' });
    await expect(field(form, 'Payment mode')).toHaveCount(0); // a credit has no payment mode
    await form.getByRole('button', { name: 'Save' }).click();
    await new Common(page).expectSuccess('Credit recorded');

    await page.reload();
    await customers.openCustomer(customer.name);
    await customers.ledger.expectBalance('Balance owed', '₹700.00');
    const cells = customers.ledger.row(0);
    await expect(cells.nth(1)).toHaveText('Credit given');
    await expect(cells.nth(2)).toContainText(`${milk.name} × 4 Packets`);
    await expect(cells.nth(2)).toContainText(`${curd.name} × 1.5 Kilograms`);
    await expect(cells.nth(3)).toHaveText('Weekly supply');
    await expect(cells.nth(4)).toHaveText(run.admin!.user.username);
    await expect(cells.nth(5)).toHaveText('+₹700.00');
    await expect(cells.nth(6)).toHaveText('₹700.00');
    await expect(customers.item(customer.name)).toContainText('₹700.00');
  });

  test('Record Payment offers 50%, 75% and the full amount owed, and a part payment lowers the balance', async ({ adminPage, make }) => {
    const customer = await make.customer();
    await make.entry(customer.id, { type: 'CREDIT_GIVEN', amount: 1234.5 });
    const page = adminPage;
    const customers = new CustomersPage(page);
    await customers.open();
    await customers.openCustomer(customer.name);

    await page.getByRole('button', { name: 'Record Payment' }).click();
    const form = customers.ledger.form('Record Payment');
    await expect(form.getByText('Currently owed: ₹1,234.50')).toBeVisible();
    await expect(form.getByPlaceholder('Search and add products')).toHaveCount(0); // a payment has no products
    const amount = customers.ledger.amount(form);
    await form.getByRole('button', { name: '50%' }).click();
    await expect(amount).toHaveValue('617.25');
    await form.getByRole('button', { name: '75%' }).click();
    await expect(amount).toHaveValue('925.88'); // rounded to whole paise
    await form.getByRole('button', { name: 'Full amount ₹1,234.50' }).click();
    await expect(amount).toHaveValue('1234.5');

    await amount.fill('400');
    await expect(form.getByText(/will be saved as advance/)).toHaveCount(0);
    await field(form, 'Payment mode').selectOption({ label: 'UPI' });
    await form.getByRole('button', { name: 'Save' }).click();
    await new Common(page).expectSuccess('Payment recorded');

    await customers.ledger.expectBalance('Balance owed', '₹834.50');
    const cells = customers.ledger.row(0);
    await expect(cells.nth(1)).toHaveText(/^Payment received\s*\(UPI\)$/);
    await expect(cells.nth(5)).toHaveText('−₹400.00');
    await expect(cells.nth(6)).toHaveText('₹834.50');
    await expect(customers.ledger.row(1).nth(6)).toHaveText('₹1,234.50');
  });

  test('paying more than is owed says the extra becomes an advance, and the customer then shows "Advance held"', async ({ adminPage, make }) => {
    const customer = await make.customer();
    await make.entry(customer.id, { type: 'CREDIT_GIVEN', amount: 700 });
    const page = adminPage;
    const customers = new CustomersPage(page);
    await customers.open();
    await customers.openCustomer(customer.name);

    const form = await customers.ledger.recordPayment('1000', { mode: 'Cash' });
    await expect(form.getByText('₹300.00 is more than the ₹700.00 owed. The extra ₹300.00 will be saved as advance.')).toBeVisible();
    // Exactly what is owed is not excess.
    await customers.ledger.amount(form).fill('700');
    await expect(form.getByText(/will be saved as advance/)).toHaveCount(0);
    await customers.ledger.amount(form).fill('1000');
    await customers.ledger.amount(form).press('Enter'); // Enter saves too
    await new Common(page).expectSuccess('Payment recorded');

    await page.reload();
    await customers.openCustomer(customer.name);
    await customers.ledger.expectBalance('Advance held', '₹300.00');
    await expect(customers.ledger.row(0).nth(6)).toHaveText('Adv ₹300.00');
    await expect(customers.item(customer.name)).toContainText('Adv ₹300.00');

    // With an advance held, every further rupee is advance again, and there are no share buttons.
    await page.getByRole('button', { name: 'Record Payment' }).click();
    const next = customers.ledger.form('Record Payment');
    await expect(next.getByText('Advance held: ₹300.00')).toBeVisible();
    await expect(next.getByRole('button', { name: '50%' })).toHaveCount(0);
    await customers.ledger.amount(next).fill('50');
    await expect(next.getByText('Nothing is owed. The whole ₹50.00 will be saved as advance.')).toBeVisible();
    await next.getByRole('button', { name: 'Cancel' }).click();
  });

  test('editing a credit changes its amount and products; the running balance follows', async ({ adminPage, make }) => {
    const customer = await make.customer();
    const bread = await make.product({ unit: 'Pieces' });
    await make.entry(customer.id, { type: 'CREDIT_GIVEN', amount: 500 });
    await make.entry(customer.id, { type: 'PAYMENT', amount: 200, payment_mode: 'CASH' });
    const page = adminPage;
    const customers = new CustomersPage(page);
    await customers.open();
    await customers.openCustomer(customer.name);

    await customers.ledger.rows().nth(1).getByRole('button', { name: 'Edit entry' }).click();
    const form = customers.ledger.form('Edit Credit');
    await expect(customers.ledger.amount(form)).toHaveValue('500');
    await customers.ledger.amount(form).fill('650');
    await pickProduct(form, bread.name, '6');
    await form.getByRole('button', { name: 'Save' }).click();
    await new Common(page).expectSuccess('Credit updated');

    await page.reload();
    await customers.openCustomer(customer.name);
    await customers.ledger.expectBalance('Balance owed', '₹450.00');
    await expect(customers.ledger.row(1).nth(2)).toHaveText(`${bread.name} × 6 Pieces`);
    await expect(customers.ledger.row(1).nth(5)).toHaveText('+₹650.00');
    await expect(customers.ledger.row(0).nth(6)).toHaveText('₹450.00');
  });

  test('editing a payment past what is owed turns the extra into an advance', async ({ adminPage, make }) => {
    const customer = await make.customer();
    await make.entry(customer.id, { type: 'CREDIT_GIVEN', amount: 300 });
    await make.entry(customer.id, { type: 'PAYMENT', amount: 100, payment_mode: 'CASH' });
    const page = adminPage;
    const customers = new CustomersPage(page);
    await customers.open();
    await customers.openCustomer(customer.name);

    await customers.ledger.rows().nth(0).getByRole('button', { name: 'Edit entry' }).click();
    const form = customers.ledger.form('Edit Payment');
    await expect(form.getByRole('button', { name: 'Full amount ₹300.00' })).toBeVisible(); // owed + its own amount
    await customers.ledger.amount(form).fill('350');
    await expect(form.getByText('₹50.00 is more than the ₹300.00 owed. The extra ₹50.00 will be saved as advance.')).toBeVisible();
    await field(form, 'Payment mode').selectOption({ label: 'Bank' });
    await form.getByRole('button', { name: 'Save' }).click();
    await new Common(page).expectSuccess('Payment updated');
    await customers.ledger.expectBalance('Advance held', '₹50.00');
    await expect(customers.ledger.row(0).nth(1)).toHaveText(/^Payment received\s*\(BANK\)$/);
  });

  test('deleting a payment asks first, says the balance goes up, and the balance goes back up', async ({ adminPage, make }) => {
    const customer = await make.customer();
    await make.entry(customer.id, { type: 'CREDIT_GIVEN', amount: 900 });
    await make.entry(customer.id, { type: 'PAYMENT', amount: 400, payment_mode: 'CASH' });
    const page = adminPage;
    const common = new Common(page);
    const customers = new CustomersPage(page);
    await customers.open();
    await customers.openCustomer(customer.name);

    await customers.ledger.rows().nth(0).getByRole('button', { name: 'Delete entry' }).click();
    await expect(common.dialog('Delete Entry')).toContainText('The balance owed will go up by ₹400.00');
    await common.cancel('Delete Entry');
    await customers.ledger.expectBalance('Balance owed', '₹500.00');

    await customers.ledger.rows().nth(0).getByRole('button', { name: 'Delete entry' }).click();
    await common.confirm('Delete Entry', 'Delete');
    await common.expectSuccess('Entry deleted');
    await customers.ledger.expectBalance('Balance owed', '₹900.00');
    await expect(customers.ledger.rows()).toHaveCount(1);
  });

  test('a credit cannot be deleted while a later payment depends on it: the reason is shown and nothing changes', async ({ adminPage, make }) => {
    const customer = await make.customer();
    await make.entry(customer.id, { type: 'CREDIT_GIVEN', amount: 200 });
    await make.entry(customer.id, { type: 'PAYMENT', amount: 200, payment_mode: 'CASH' });
    const page = adminPage;
    const common = new Common(page);
    const customers = new CustomersPage(page);
    await customers.open();
    await customers.openCustomer(customer.name);
    await customers.ledger.rows().nth(1).getByRole('button', { name: 'Delete entry' }).click();
    await expect(common.dialog('Delete Entry')).toContainText('The balance owed will go down by ₹200.00');
    await common.confirm('Delete Entry', 'Delete');
    await common.expectError('Cannot delete: a later payment would then be larger than the amount owed.');
    await expect(customers.ledger.rows()).toHaveCount(2);
  });

  test('the column filters run on the server, say how many entries match, and Clear restores the list', async ({ adminPage, make }) => {
    const customer = await make.customer();
    await make.entry(customer.id, { type: 'CREDIT_GIVEN', amount: 100, note: 'morning milk' });
    await make.entry(customer.id, { type: 'CREDIT_GIVEN', amount: 250, note: 'evening curd' });
    await make.entry(customer.id, { type: 'PAYMENT', amount: 50, payment_mode: 'UPI' });
    const page = adminPage;
    const customers = new CustomersPage(page);
    await customers.open();
    await customers.openCustomer(customer.name);
    await expect(customers.ledger.rows()).toHaveCount(3);

    await page.getByRole('button', { name: /Filters/ }).click();
    await page.getByLabel('Type').selectOption({ label: 'Payment received' });
    await expect(page.getByText('1 of 3 entries match')).toBeVisible();
    await expect(customers.ledger.rows()).toHaveCount(1);

    await page.getByLabel('Type').selectOption({ index: 0 });
    await page.getByLabel('Note contains').fill('curd');
    await expect(page.getByText('1 of 3 entries match')).toBeVisible();
    await expect(customers.ledger.row(0).nth(3)).toHaveText('evening curd');

    await page.getByLabel('Note contains').fill('');
    await page.getByLabel('Min amount (₹)').fill('90');
    await page.getByLabel('Max amount (₹)').fill('260');
    await expect(page.getByText('2 of 3 entries match')).toBeVisible();

    await page.getByLabel('Max amount (₹)').fill('');
    await page.getByLabel('Min amount (₹)').fill('5000');
    await expect(page.getByText('No entries match these filters')).toBeVisible();
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(customers.ledger.rows()).toHaveCount(3);
  });

  test('the deep link /customers/:id opens the same ledger with a way back to the list', async ({ adminPage, make }) => {
    const customer = await make.customer();
    await make.entry(customer.id, { type: 'CREDIT_GIVEN', amount: 75 });
    await adminPage.goto(`/customers/${customer.id}`);
    await expect(adminPage.getByRole('heading', { level: 2, name: customer.name })).toBeVisible();
    await expect(adminPage.getByText('Balance owed', { exact: true }).locator('xpath=..')).toContainText('₹75.00');
    await adminPage.getByRole('link', { name: /Back|Customer/ }).first().click();
    await expect(adminPage).toHaveURL(/\/customers$/);
  });
});
