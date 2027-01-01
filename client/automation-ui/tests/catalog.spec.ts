import { test, expect } from '../src/fixtures';
import { Common, field, modal, row } from '../src/pages/common';

test.describe('Categories', () => {
  test('an admin creates a category, sees it after a reload, edits it and archives it', async ({ adminPage, adminApi, make, onCleanup }) => {
    const page = adminPage;
    const common = new Common(page);
    const name = make.name('cat');
    onCleanup(async () => {
      const found = ((await adminApi.get('/api/categories')).body as any[]).find((c) => c.name === name || c.name === `${name}-x`);
      if (found) await adminApi.del(`/api/categories/${found.id}`);
    });
    await page.goto('/categories');
    await page.getByRole('button', { name: 'Add Category' }).click();
    const form = modal(page, 'Add New Category');
    await field(form, 'Name').fill(name);
    await field(form, 'Description').fill('Made by UI automation');
    await expect(form.getByText('Active')).toHaveCount(0); // a new category is always active
    await form.getByRole('button', { name: 'Save' }).click();
    await common.expectSuccess('Category created successfully');

    await page.reload();
    await page.getByPlaceholder('Search by name...').fill(name);
    await expect(row(page, name)).toContainText('Made by UI automation');
    await expect(row(page, name)).toContainText('Active');

    await page.getByRole('button', { name: `Edit ${name}` }).click();
    const edit = modal(page, 'Edit Category');
    await expect(field(edit, 'Name')).toHaveValue(name);
    await field(edit, 'Name').fill(`${name}-x`);
    await edit.getByRole('button', { name: 'Save' }).click();
    await common.expectSuccess('Category updated successfully');
    await page.getByPlaceholder('Search by name...').fill(`${name}-x`);
    await expect(row(page, `${name}-x`)).toBeVisible();

    await page.getByRole('button', { name: `Archive ${name}-x` }).click();
    await common.confirm('Archive Category', 'Archive');
    await common.expectSuccess('Category archived successfully');
    await page.reload();
    await page.getByPlaceholder('Search by name...').fill(name);
    await expect(row(page, `${name}-x`)).toHaveCount(0); // the list shows active categories only
  });

  test('a duplicate name is refused with the server message and the form stays open', async ({ adminPage, make }) => {
    const existing = await make.category();
    await adminPage.goto('/categories');
    await adminPage.getByRole('button', { name: 'Add Category' }).click();
    const form = modal(adminPage, 'Add New Category');
    await field(form, 'Name').fill(existing.name);
    await form.getByRole('button', { name: 'Save' }).click();
    await new Common(adminPage).expectError(/already exists/i);
    await expect(form).toBeVisible();
  });

  test('cancelling the archive confirmation keeps the category', async ({ adminPage, make }) => {
    const category = await make.category();
    await adminPage.goto('/categories');
    await adminPage.getByPlaceholder('Search by name...').fill(category.name);
    await adminPage.getByRole('button', { name: `Archive ${category.name}` }).click();
    await new Common(adminPage).cancel('Archive Category');
    await adminPage.reload();
    await adminPage.getByPlaceholder('Search by name...').fill(category.name);
    await expect(row(adminPage, category.name)).toContainText('Active');
  });

  test('the product count follows the products in the category', async ({ adminPage, make }) => {
    const category = await make.category();
    await make.product({ category_id: category.id });
    await make.product({ category_id: category.id });
    await adminPage.goto('/categories');
    await adminPage.getByPlaceholder('Search by name...').fill(category.name);
    await expect(row(adminPage, category.name).getByRole('cell').nth(2)).toHaveText('2');
  });
});

test.describe('Products', () => {
  test('an admin adds a product to a category, finds it by search after a reload, edits it and archives it', async ({ adminPage, adminApi, make, onCleanup }) => {
    const page = adminPage;
    const common = new Common(page);
    const category = await make.category();
    const name = make.name('prod');
    onCleanup(async () => {
      const found = ((await adminApi.get('/api/products?include_inactive=true')).body as any[]).find((p) => p.name === name);
      if (found) await adminApi.del(`/api/products/${found.id}`);
    });
    await page.goto('/products');
    await page.getByRole('button', { name: 'Add Product' }).click();
    const form = modal(page, 'Add New Product');
    await expect(field(form, 'Unit')).toHaveValue('Liters');
    await field(form, 'Name').fill(name);
    await field(form, 'Category').selectOption({ label: category.name });
    await field(form, 'Type').fill('Toned Milk 500ml');
    await field(form, 'Unit').selectOption('Packets');
    await form.getByRole('button', { name: 'Save' }).click();
    await common.expectSuccess(/Product (created|added) successfully/);

    await page.reload();
    // Search matches the category name too, and the product sits under its category header.
    await page.getByPlaceholder('Search by name, type, or category...').fill(category.name);
    const productRow = row(page, name);
    await expect(productRow).toContainText(category.name);
    await expect(productRow).toContainText('Toned Milk 500ml');
    await expect(productRow).toContainText('Packets');
    await expect(page.getByRole('cell', { name: category.name, exact: true }).first()).toBeVisible();

    await page.getByRole('button', { name: `Edit ${name}` }).click();
    const edit = modal(page, 'Edit Product');
    await expect(field(edit, 'Category')).toHaveValue(String(category.id));
    await field(edit, 'Type').fill('Full Cream 1L');
    await edit.getByRole('button', { name: 'Save' }).click();
    await common.expectSuccess('Product updated successfully');
    await page.getByPlaceholder('Search by name, type, or category...').fill('Full Cream 1L');
    await expect(row(page, name)).toBeVisible();

    await page.getByRole('button', { name: `Archive ${name}` }).click();
    await common.confirm('Archive Product', 'Archive');
    await common.expectSuccess('Product archived successfully');
  });

  test('an archived category is not offered for a new product', async ({ adminPage, adminApi, make }) => {
    const category = await make.category();
    await adminApi.must('DELETE', `/api/categories/${category.id}`);
    await adminPage.goto('/products');
    await adminPage.getByRole('button', { name: 'Add Product' }).click();
    const form = modal(adminPage, 'Add New Product');
    await expect(field(form, 'Category').locator('option', { hasText: category.name })).toHaveCount(0);
  });

  test('archiving a category takes its products off the product list', async ({ adminPage, adminApi, make }) => {
    const product = await make.product();
    await adminApi.must('DELETE', `/api/categories/${product.category.id}`);
    await adminPage.goto('/products');
    await adminPage.getByPlaceholder('Search by name, type, or category...').fill(product.name);
    await expect(row(adminPage, product.name)).toHaveCount(0);
  });
});

test.describe('Rate sheet', () => {
  test('an admin sets a rate; the purchase price, selling price and profit show, and an edit changes them', async ({ adminPage, make }) => {
    const page = adminPage;
    const common = new Common(page);
    const product = await make.product();
    await page.goto('/rates');
    await page.getByRole('button', { name: 'Update Rates' }).click();
    const form = modal(page, 'Add New Rate');
    await field(form, 'Product').selectOption({ label: product.name });
    await field(form, 'Purchase Price').fill('42.5');
    await field(form, 'Selling Price').fill('50');
    await form.getByRole('button', { name: 'Save' }).click();
    await common.expectSuccess('Rate added successfully');

    await page.reload();
    await page.getByPlaceholder('Search by product name...').fill(product.name);
    const rateRow = row(page, product.name);
    await expect(rateRow.getByRole('cell')).toHaveText([product.name, '₹42.50', '₹50.00', '₹7.50', /\d/, '']);

    await page.getByRole('button', { name: `Edit rate for ${product.name}` }).click();
    const edit = modal(page, 'Edit Rate');
    await expect(field(edit, 'Product')).toBeDisabled();
    await field(edit, 'Selling Price').fill('55');
    await edit.getByRole('button', { name: 'Save' }).click();
    await common.expectSuccess('Rate updated successfully');
    await expect(row(page, product.name).getByRole('cell').nth(3)).toHaveText('₹12.50');
  });

  test('deleting a rate asks first and removes it from the sheet', async ({ adminPage, make }) => {
    const product = await make.product();
    await make.rate(product.id, 20, 24);
    await adminPage.goto('/rates');
    await adminPage.getByPlaceholder('Search by product name...').fill(product.name);
    await adminPage.getByRole('button', { name: `Delete rate for ${product.name}` }).click();
    const common = new Common(adminPage);
    await common.confirm('Delete Rate', 'Delete');
    await common.expectSuccess('Rate deleted successfully');
    await adminPage.reload();
    await adminPage.getByPlaceholder('Search by product name...').fill(product.name);
    await expect(row(adminPage, product.name)).toHaveCount(0);
  });

  test('a regular admin cannot pick a past effective date; a super admin can', async ({ adminPage, superPage, run }) => {
    for (const [page, isSuper] of [[adminPage, Boolean(run.admin!.user.isSuperAdmin)], [superPage, true]] as const) {
      await page.goto('/rates');
      await page.getByRole('button', { name: 'Update Rates' }).click();
      const form = modal(page, 'Add New Rate');
      const date = field(form, 'Effective Date');
      if (isSuper) {
        await expect(date).not.toHaveAttribute('min', /.+/);
        await expect(form.getByText('Only super admins can set past dates')).toHaveCount(0);
      } else {
        await expect(date).toHaveAttribute('min', await date.getAttribute('max') as string);
        await expect(form.getByText('Only super admins can set past dates')).toBeVisible();
      }
    }
  });
});
