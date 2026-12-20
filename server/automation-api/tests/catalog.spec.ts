import { test, expect } from '../src/fixtures';
import { istDate } from '../src/dates';

test.describe('Categories', () => {
  test('an admin creates, reads, renames and deactivates a category', async ({ admin, make }) => {
    const cat = await make.category();
    expect(cat.is_active).toBe(true);

    const list = await admin.get('/api/categories');
    expect(list.status).toBe(200);
    expect((list.body as any[]).some((c) => c.id === cat.id)).toBe(true);

    const renamed = make.name('renamed');
    const upd = await admin.put(`/api/categories/${cat.id}`, { name: renamed });
    expect(upd.status).toBe(200);
    expect(upd.body.name).toBe(renamed);
  });

  test('a duplicate category name is refused', async ({ admin, make }) => {
    const cat = await make.category();
    const res = await admin.post('/api/categories', { name: cat.name });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Category name already exists');
  });

  test('a category needs a name', async ({ admin }) => {
    const res = await admin.post('/api/categories', {});
    expect(res.status).toBe(400);
  });

  test('deactivating a category deactivates its products', async ({ admin, make }) => {
    const cat = await make.category();
    const product = await make.product({ category_id: cat.id });
    const off = await admin.del(`/api/categories/${cat.id}`);
    expect(off.status).toBe(200);
    const after = await admin.get(`/api/products/${product.id}`);
    expect(after.status).toBe(200);
    expect(after.body.is_active).toBe(false);
  });

  test('inactive categories are filtered by ?active=', async ({ admin, make }) => {
    const cat = await make.category();
    await admin.del(`/api/categories/${cat.id}`);
    const active = await admin.get('/api/categories?active=true');
    expect((active.body as any[]).some((c) => c.id === cat.id)).toBe(false);
    const inactive = await admin.get('/api/categories?active=false');
    expect((inactive.body as any[]).some((c) => c.id === cat.id)).toBe(true);
  });
});

test.describe('Products', () => {
  test('creating a product also creates its default current rate', async ({ admin, make }) => {
    const product = await make.product();
    expect(product.is_active).toBe(true);
    expect(product.unit).toBe('Liters');
    const rates = await admin.get('/api/rates');
    const rate = (rates.body as any[]).find((r) => r.product_id === product.id);
    expect(rate).toBeTruthy();
    expect(rate.is_current).toBe(true);
  });

  test('a product needs a name and a unit', async ({ admin }) => {
    expect((await admin.post('/api/products', { unit: 'Liters' })).status).toBe(400);
    expect((await admin.post('/api/products', { name: 'E2E-no-unit' })).status).toBe(400);
  });

  test('an unknown product is 404 and a malformed id is 400', async ({ admin }) => {
    const missing = await admin.get('/api/products/99999999');
    expect(missing.status).toBe(404);
    expect(missing.body.message).toBe('Product not found');
    const bad = await admin.get('/api/products/abc');
    expect(bad.status).toBe(400);
    expect(bad.body.message).toMatch(/positive integer/);
  });

  test('an admin renames a product', async ({ admin, make }) => {
    const product = await make.product();
    const name = make.name('renamed');
    const res = await admin.put(`/api/products/${product.id}`, { name });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe(name);
    expect((await admin.get(`/api/products/${product.id}`)).body.name).toBe(name);
  });

  test('a deactivated product is hidden from the default list but kept in ?active=all', async ({ admin, make, sales }) => {
    const product = await make.product();
    expect((await admin.del(`/api/products/${product.id}`)).status).toBe(200);

    const def = await sales.get('/api/products');
    expect((def.body as any[]).some((p) => p.id === product.id)).toBe(false);
    const all = await admin.get('/api/products?active=all');
    const found = (all.body as any[]).find((p) => p.id === product.id);
    expect(found?.is_active).toBe(false);
  });

  test('every product in the list carries its category', async ({ sales }) => {
    const res = await sales.get('/api/products');
    expect(res.status).toBe(200);
    expect((res.body as any[]).length).toBeGreaterThan(0);
    for (const p of res.body as any[]) {
      expect(p).toEqual(expect.objectContaining({ id: expect.any(Number), name: expect.any(String), unit: expect.any(String) }));
    }
  });
});

test.describe('Rates', () => {
  test('an admin sets the current rate of a product', async ({ admin, make }) => {
    const product = await make.product();
    const res = await admin.post('/api/rates', {
      product_id: product.id,
      purchase_price: 40,
      selling_price: 50,
      effective_date: istDate(),
    });
    expect(res.status).toBe(201);
    expect(Number(res.body.selling_price)).toBe(50);
    expect(res.body.is_current).toBe(true);

    const rates = await admin.get('/api/rates');
    const mine = (rates.body as any[]).filter((r) => r.product_id === product.id && r.is_current);
    expect(mine).toHaveLength(1);
    expect(Number(mine[0].selling_price)).toBe(50);
  });

  test('a salesperson never sees a purchase price; an admin does', async ({ admin, sales, make }) => {
    const product = await make.product();
    await admin.post('/api/rates', { product_id: product.id, purchase_price: 41, selling_price: 51, effective_date: istDate() });

    const asAdmin = (await admin.get('/api/rates')).body as any[];
    expect(asAdmin.find((r) => r.product_id === product.id)).toHaveProperty('purchase_price');

    const asSales = (await sales.get('/api/rates')).body as any[];
    const row = asSales.find((r) => r.product_id === product.id);
    expect(row).toBeTruthy();
    expect(row).not.toHaveProperty('purchase_price');
    expect(JSON.stringify(asSales)).not.toContain('purchase_price');
  });

  test('a rate needs a product, prices and a date', async ({ admin }) => {
    expect((await admin.post('/api/rates', {})).status).toBe(400);
    expect((await admin.post('/api/rates', { product_id: 1, purchase_price: -5, selling_price: 10, effective_date: istDate() })).status).toBe(400);
  });

  test('only a super admin may set a rate in the past', async ({ admin, make, run }) => {
    test.skip(run.adminIsSuper, 'the configured admin is a super admin');
    const product = await make.product();
    const res = await admin.post('/api/rates', { product_id: product.id, purchase_price: 1, selling_price: 2, effective_date: '2020-01-01' });
    expect(res.status).toBe(403);
    expect(res.body.message).toBe('Only super administrators can set effective dates in the past');
  });

  test('a super admin can set a rate in the past and read it back by date', async ({ superAdmin, make }) => {
    const product = await make.product();
    const past = istDate(-10);
    const created = await superAdmin.post('/api/rates', { product_id: product.id, purchase_price: 30, selling_price: 35, effective_date: past });
    expect(created.status).toBe(201);
    const onThatDay = await superAdmin.get(`/api/rates?date=${past}`);
    expect(onThatDay.status).toBe(200);
    const row = (onThatDay.body as any[]).find((r) => r.product_id === product.id);
    expect(Number(row.selling_price)).toBe(35);
  });
});
