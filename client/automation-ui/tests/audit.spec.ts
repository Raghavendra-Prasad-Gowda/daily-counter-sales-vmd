import { test, expect } from '../src/fixtures';
import { AuditPage } from '../src/pages/audit';

// The super admin's audit trail: a change made through the API shows up with who did it and the values it set.

test.describe('Audit logs (super admin)', () => {
  test('a customer created by the admin is listed with its new values, and the filters narrow the list', async ({ run, make, superPage }) => {
    const customer = await make.customer({ mobile: '9123456780' });
    const audit = new AuditPage(superPage);
    await audit.open();

    await audit.filter('Action', 'Customer Created');
    await audit.filter('User', run.admin!.user.username);

    const row = audit.rows().filter({ hasText: run.admin!.user.username }).first();
    await expect(row).toContainText('Customer Created');
    await expect(row).toContainText('Customers');
    await expect(audit.rows()).not.toHaveCount(0);
    // Newest first: the customer this test just created is on top.
    const details = await audit.details(audit.rows().first());
    await expect(details).toContainText('After');
    await expect(details).toContainText(customer.name);
    await expect(details).toContainText('9123456780');

    // Every listed row matches the filters.
    for (const text of await audit.rows().allInnerTexts()) expect(text).toContain('Customer Created');

    // A day with no such event shows an empty list.
    await audit.dates('2000-01-01', '2000-01-01');
    await expect(audit.rows()).toHaveCount(0);
    await expect(superPage.getByText('No audit records found')).toBeVisible();
  });
});
