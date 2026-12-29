import { test, expect } from '../src/fixtures';
import { Common, field, modal } from '../src/pages/common';
import { CustomersPage } from '../src/pages/customers';

// Admin Customer Credit: the list, adding customers, and the customer lifecycle (delete / restore).
test.describe('Customer list', () => {
  test('an admin adds a customer; after a reload it is listed and opens with an empty ledger and a Created by chip', async ({ adminPage, adminApi, make, onCleanup, run }) => {
    const page = adminPage;
    const customers = new CustomersPage(page);
    const name = make.name('cust');
    const mobile = `9${String(Date.now()).slice(-9)}`;
    onCleanup(async () => {
      const found = (await adminApi.get(`/api/customers?search=${encodeURIComponent(name)}&include_inactive=true`)).body?.customers?.[0];
      if (found) await adminApi.del(`/api/customers/${found.id}`);
    });
    await customers.open();
    await expect(page.getByText('Select a customer')).toBeVisible(); // nothing is opened on its own
    await page.getByRole('button', { name: 'Add Customer' }).click();
    const form = modal(page, 'Add New Customer');
    await field(form, 'Name').fill(`  ${name}  `);
    await field(form, 'Mobile').fill(` ${mobile} `);
    await form.getByRole('button', { name: 'Save' }).click();
    await new Common(page).expectSuccess('Customer created successfully');

    await page.reload();
    await customers.search.fill(name);
    await expect(customers.item(name)).toContainText(mobile); // trimmed on the way in
    await expect(customers.item(name)).toContainText('₹0.00');
    await customers.openCustomer(name);
    await expect(page.getByText(`Created by ${run.admin!.user.username}`)).toBeVisible();
    await customers.ledger.expectBalance('Balance owed', '₹0.00');
    await expect(page.getByText('No entries yet')).toBeVisible();
  });

  test('a name that is already taken is flagged before saving (ignoring case and spaces) and Save stays disabled', async ({ adminPage, make }) => {
    const existing = await make.customer();
    const page = adminPage;
    await new CustomersPage(page).open();
    await page.getByRole('button', { name: 'Add Customer' }).click();
    const form = modal(page, 'Add New Customer');
    await field(form, 'Name').fill(`  ${existing.name.toUpperCase().replace(/-/g, '-')}  `);
    await field(form, 'Mobile').fill('9123456780');
    await expect(form.getByRole('alert')).toContainText('already exists. Open them from the list instead.');
    await expect(form.getByRole('button', { name: 'Save' })).toBeDisabled();
    // A name that merely contains the other one is fine.
    await field(form, 'Name').fill(`${existing.name}-2`);
    await expect(form.getByRole('alert')).toHaveCount(0);
    await expect(form.getByRole('button', { name: 'Save' })).toBeEnabled();
    await form.getByRole('button', { name: 'Cancel' }).click();
    await expect(form).toBeHidden();
  });

  test('a mobile number the server rejects shows its reason and keeps the form open', async ({ adminPage, make }) => {
    const page = adminPage;
    await new CustomersPage(page).open();
    await page.getByRole('button', { name: 'Add Customer' }).click();
    const form = modal(page, 'Add New Customer');
    await field(form, 'Name').fill(make.name('cust'));
    // Too short: the browser refuses to submit at all.
    await field(form, 'Mobile').fill('12345');
    await form.getByRole('button', { name: 'Save' }).click();
    expect(await field(form, 'Mobile').evaluate((el: HTMLInputElement) => el.validity.valid)).toBe(false);
    await expect(form).toBeVisible();
    // 16 digits pass the browser hint but break the server's 10–15 digit rule.
    await field(form, 'Mobile').fill('1234567890123456');
    await form.getByRole('button', { name: 'Save' }).click();
    await new Common(page).expectError('Enter a valid mobile number (10–15 digits)');
    await expect(form).toBeVisible();
  });

  test('search finds a customer by mobile; Pending, Cleared and Advance chips follow the balance', async ({ adminPage, make }) => {
    const owes = await make.customer();
    const settled = await make.customer();
    const ahead = await make.customer();
    await make.entry(owes.id, { type: 'CREDIT_GIVEN', amount: 250 });
    await make.entry(ahead.id, { type: 'PAYMENT', amount: 80, payment_mode: 'CASH', allow_excess: true });
    const page = adminPage;
    const customers = new CustomersPage(page);
    await customers.open();

    await customers.search.fill(owes.mobile);
    await expect(customers.item(owes.name)).toContainText('₹250.00');

    const prefix = owes.name.split('-cust-')[0]; // the run id: all three, nobody else
    await customers.search.fill(prefix);
    await customers.chip('Pending').click();
    await expect(customers.chip('Pending')).toHaveAttribute('aria-pressed', 'true');
    await expect(customers.item(owes.name)).toBeVisible();
    await expect(customers.item(settled.name)).toHaveCount(0);
    await expect(customers.item(ahead.name)).toHaveCount(0);

    await customers.chip('Cleared').click();
    await expect(customers.item(settled.name)).toBeVisible();
    await expect(customers.item(owes.name)).toHaveCount(0);

    await customers.chip('Advance').click();
    await expect(customers.item(ahead.name)).toContainText('Adv ₹80.00');
    await expect(customers.item(owes.name)).toHaveCount(0);
  });

  test("Today's Credit and Today's Recovery show what each customer had today", async ({ adminPage, make }) => {
    const customer = await make.customer();
    await make.entry(customer.id, { type: 'CREDIT_GIVEN', amount: 300 });
    await make.entry(customer.id, { type: 'PAYMENT', amount: 120, payment_mode: 'UPI' });
    const customers = new CustomersPage(adminPage);
    await customers.open();
    await customers.search.fill(customer.name);
    await customers.chip("Today's Credit").click();
    await expect(customers.item(customer.name)).toContainText('Credit today ₹300.00');
    await customers.chip("Today's Recovery").click();
    await expect(customers.item(customer.name)).toContainText('Paid today ₹120.00');
    await expect(customers.item(customer.name)).toContainText('₹180.00');
  });

  test('a customer who still owes cannot be deleted; once settled they are deleted and can be restored', async ({ adminPage, make }) => {
    const customer = await make.customer();
    await make.entry(customer.id, { type: 'CREDIT_GIVEN', amount: 150.5 });
    const page = adminPage;
    const customers = new CustomersPage(page);
    const common = new Common(page);
    await customers.open();
    await customers.openCustomer(customer.name);

    await page.getByRole('button', { name: `Delete ${customer.name}` }).click();
    await common.confirm('Delete Customer', 'Delete');
    await common.expectError('Cannot delete: customer still owes ₹150.50. Settle the balance first.');

    const form = await customers.ledger.recordPayment('150.50');
    await form.getByRole('button', { name: 'Save' }).click();
    await common.expectSuccess('Payment recorded');
    await customers.ledger.expectBalance('Balance owed', '₹0.00');

    await page.getByRole('button', { name: `Delete ${customer.name}` }).click();
    await common.confirm('Delete Customer', 'Delete');
    await common.expectSuccess('Customer deleted');
    await page.reload();
    await customers.search.fill(customer.name);
    await expect(customers.item(customer.name)).toHaveCount(0);

    await page.getByLabel('Show deleted customers').check();
    await expect(customers.item(customer.name)).toContainText('Deleted');
    await customers.item(customer.name).click();
    // A deleted customer's ledger is read-only.
    await expect(page.getByRole('button', { name: 'Record Payment' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Edit entry' })).toHaveCount(0);
    await page.getByRole('button', { name: `Restore ${customer.name}` }).click();
    await common.expectSuccess('Customer restored');
    await expect(page.getByRole('button', { name: 'Record Payment' })).toBeVisible();
  });

  test('reordering is a confirmed mode: moving a customer to the top and saving persists the order', async ({ adminPage, adminApi, make }) => {
    const first = await make.customer();
    const second = await make.customer();
    const page = adminPage;
    const common = new Common(page);
    const customers = new CustomersPage(page);
    await customers.open();
    await page.getByRole('button', { name: 'Reorder customers' }).click();
    await common.confirm('Reorder customers', 'Start reordering');
    await expect(page.getByRole('button', { name: 'Save order' })).toBeVisible();
    // The newest customer (second) sits after the first; move it to the top.
    await page.getByRole('button', { name: `Move ${second.name} to top` }).click();
    await expect(page.getByRole('button', { name: `Move ${second.name} to top` })).toBeDisabled();
    await page.getByRole('button', { name: 'Save order' }).click();
    await common.confirm('Save new order', 'Save order');
    await common.expectSuccess('Customer order saved');

    const list = (await adminApi.must('GET', '/api/customers?limit=100&page=1')).customers as any[];
    expect(list[0].id).toBe(second.id);
    void first;
  });
});

// Resetting deletes history for good: only ever choose a customer this test created, never "All customers".
test.describe('Reset balances (super admin)', () => {
  test('the super admin clears one customer\'s history; an ordinary admin has no such button', async ({ superPage, adminPage, adminApi, make }) => {
    const customer = await make.customer();
    await make.entry(customer.id, { type: 'CREDIT_GIVEN', amount: 450 });
    const gone = await make.customer();
    await adminApi.must('DELETE', `/api/customers/${gone.id}`);

    const plain = new CustomersPage(adminPage);
    await plain.open();
    await expect(adminPage.getByRole('button', { name: 'Add Customer' })).toBeVisible();
    await expect(adminPage.getByRole('button', { name: 'Reset Balances' })).toHaveCount(0);

    const customers = new CustomersPage(superPage);
    await customers.open();
    await customers.openCustomer(customer.name);
    await customers.ledger.expectBalance('Balance owed', '₹450.00');
    await superPage.getByRole('button', { name: 'Reset Balances' }).click();
    const dialog = superPage.getByRole('dialog', { name: 'Reset credit balances' });
    await dialog.getByLabel('Customer').selectOption({ label: customer.name });
    await expect(dialog.getByRole('option', { name: gone.name })).toHaveCount(0); // deleted customers are not listed
    await expect(dialog.getByRole('button', { name: 'Delete entries' })).toBeDisabled();
    await dialog.getByLabel('Type RESET to confirm').fill('RESET');
    await dialog.getByRole('button', { name: 'Delete entries' }).click();
    await new Common(superPage).expectSuccess('Balances reset: 1 entry deleted');
    await expect(customers.item(customer.name)).toContainText('₹0.00');
    expect((await adminApi.must('GET', `/api/customers/${customer.id}/ledger`)).entries).toHaveLength(0);
  });
});
