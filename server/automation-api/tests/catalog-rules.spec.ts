import { test, expect } from '../src/fixtures';
import { istDate } from '../src/dates';

const today = istDate();
const num = (v: unknown) => Number(v);

test.describe('Categories: rules', () => {
  test('the name is limited to 255 characters and the description to 500', async ({ admin, make }) => {
    expect((await admin.post('/api/categories', { name: 'x'.repeat(256) })).status).toBe(400);
    expect((await admin.post('/api/categories', { name: make.name('cat'), description: 'd'.repeat(501) })).status).toBe(400);
    const ok = await make.category({ description: 'dairy things' });
    expect(ok.description).toBe('dairy things');
  });

  test('renaming to a name that exists is refused; an empty name is refused', async ({ admin, make }) => {
    const a = await make.category();
    const b = await make.category();
    const clash = await admin.put(`/api/categories/${b.id}`, { name: a.name });
    expect(clash.status).toBe(400);
    expect(clash.body.message).toBe('Category name already exists');
    expect((await admin.put(`/api/categories/${b.id}`, { name: '' })).status).toBe(400);
  });

  test('an unknown category is 404 on update and delete; a malformed id is 400', async ({ admin }) => {
    expect((await admin.put('/api/categories/99999999', { name: 'x' })).status).toBe(404);
    expect((await admin.del('/api/categories/99999999')).status).toBe(404);
    expect((await admin.put('/api/categories/abc', { name: 'x' })).status).toBe(400);
  });

  test('switching a category off with an edit takes its products and their current rates off too', async ({ admin, make }) => {
    const cat = await make.category();
    const product = await make.product({ category_id: cat.id });
    const current = async () => ((await admin.get('/api/rates')).body as any[]).some((r) => r.product_id === product.id);
    expect(await current()).toBe(true);

    expect((await admin.put(`/api/categories/${cat.id}`, { is_active: false })).status).toBe(200);
    expect((await admin.get(`/api/products/${product.id}`)).body.is_active).toBe(false);
    expect(await current()).toBe(false);
  });

  test('deleting a category also takes its products\' current rates off the sheet', async ({ admin, make }) => {
    const cat = await make.category();
    const product = await make.product({ category_id: cat.id });
    expect((await admin.del(`/api/categories/${cat.id}`)).status).toBe(200);
    expect(((await admin.get('/api/rates')).body as any[]).some((r) => r.product_id === product.id)).toBe(false);
  });

  test('reactivating a category works, and its description can be edited', async ({ admin, make }) => {
    const category = await make.category();
    await admin.del(`/api/categories/${category.id}`);
    const back = await admin.put(`/api/categories/${category.id}`, { is_active: true, description: 'back again' });
    expect(back.status).toBe(200);
    expect(back.body).toMatchObject({ is_active: true, description: 'back again' });
  });

  test('deleting a category soft-deletes it: it leaves the default list but stays in ?active=false', async ({ admin, make }) => {
    const category = await make.category();
    expect((await admin.del(`/api/categories/${category.id}`)).status).toBe(200);
    const active = (await admin.get('/api/categories?active=true')).body as any[];
    expect(active.some((c) => c.id === category.id)).toBe(false);
    const inactive = (await admin.get('/api/categories?active=false')).body as any[];
    expect(inactive.find((c) => c.id === category.id)?.is_active).toBe(false);
  });

  test('reorder saves the new positions; an empty list, a negative position and an unknown id are refused', async ({ admin, make }) => {
    const a = await make.category();
    const b = await make.category();
    const res = await admin.patch('/api/categories/reorder', { categoryOrders: [{ id: a.id, display_order: 9001 }, { id: b.id, display_order: 9000 }] });
    expect(res.status).toBe(200);
    const list = (await admin.get('/api/categories?active=true')).body as any[];
    expect(list.find((c) => c.id === a.id).display_order).toBe(9001);
    expect(list.find((c) => c.id === b.id).display_order).toBe(9000);
    expect(list.findIndex((c) => c.id === b.id)).toBeLessThan(list.findIndex((c) => c.id === a.id));

    expect((await admin.patch('/api/categories/reorder', { categoryOrders: [] })).status).toBe(400);
    expect((await admin.patch('/api/categories/reorder', { categoryOrders: [{ id: a.id, display_order: -1 }] })).status).toBe(400);
    // One unknown id fails the whole reorder: the known category keeps its place (one transaction).
    const unknown = await admin.patch('/api/categories/reorder', { categoryOrders: [{ id: a.id, display_order: 1 }, { id: 99999999, display_order: 2 }] });
    expect(unknown.status).toBe(404);
    expect(unknown.body.message).toBe('Record not found');
    const after = (await admin.get('/api/categories')).body as any[];
    expect(after.find((c) => c.id === a.id).display_order).not.toBe(1);
  });

  test('a salesperson can list categories but not change them', async ({ sales, make }) => {
    const category = await make.category();
    expect((await sales.get('/api/categories')).status).toBe(200);
    expect((await sales.post('/api/categories', { name: 'nope' })).status).toBe(403);
    expect((await sales.put(`/api/categories/${category.id}`, { name: 'nope' })).status).toBe(403);
    expect((await sales.del(`/api/categories/${category.id}`)).status).toBe(403);
    expect((await sales.patch('/api/categories/reorder', { categoryOrders: [{ id: category.id, display_order: 1 }] })).status).toBe(403);
  });
});

test.describe('Products: rules', () => {
  test('name, unit and type length limits', async ({ admin, make }) => {
    const base = { name: make.name('prod'), unit: 'Liters' };
    expect((await admin.post('/api/products', { ...base, name: 'x'.repeat(256) })).status).toBe(400);
    expect((await admin.post('/api/products', { ...base, unit: 'u'.repeat(51) })).status).toBe(400);
    expect((await admin.post('/api/products', { ...base, type: 't'.repeat(101) })).status).toBe(400);
    expect((await admin.post('/api/products', { ...base, unit: '' })).status).toBe(400);
  });

  test('an unknown category on create is refused', async ({ admin, make }) => {
    const name = make.name('prod');
    const res = await admin.post('/api/products', { name, unit: 'Liters', category_id: 99999999 });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Category not found');
    // Nothing is created: neither the product nor its default rate.
    const all = (await admin.get('/api/products?active=all')).body as any[];
    expect(all.find((p) => p.name === name)).toBeUndefined();
  });

  test('moving a product to an unknown category is refused and leaves it where it was', async ({ admin, make }) => {
    const product = await make.product();
    const res = await admin.put(`/api/products/${product.id}`, { category_id: 99999999 });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Category not found');
    expect((await admin.get(`/api/products/${product.id}`)).body.category_id).toBe(product.category_id);
  });

  test('an admin moves a product to another category, changes its unit and type', async ({ admin, make }) => {
    const product = await make.product();
    const target = await make.category();
    const res = await admin.put(`/api/products/${product.id}`, { category_id: target.id, unit: 'Packets', type: 'Curd' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ category_id: target.id, unit: 'Packets', type: 'Curd' });
    const read = await admin.get(`/api/products/${product.id}`);
    expect(read.body.category_id).toBe(target.id);
  });

  test('an admin takes a product out of its category with category_id: null', async ({ admin, make }) => {
    const product = await make.product();
    const res = await admin.put(`/api/products/${product.id}`, { category_id: null });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ category_id: null, category: null });
    expect((await admin.get(`/api/products/${product.id}`)).body.category_id).toBeNull();
  });

  test('deactivating a product switches off its current rate; reactivating the product brings it back as a product', async ({ admin, make }) => {
    const product = await make.product();
    const rates = async () => ((await admin.get('/api/rates')).body as any[]).filter((r) => r.product_id === product.id);
    expect(await rates()).toHaveLength(1);
    expect((await admin.put(`/api/products/${product.id}`, { is_active: false })).status).toBe(200);
    expect(await rates()).toHaveLength(0);
    const back = await admin.put(`/api/products/${product.id}`, { is_active: true });
    expect(back.body.is_active).toBe(true);
  });

  test('a deleted product keeps its rate history and stays readable by id', async ({ admin, make, superAdmin }) => {
    const product = await make.product();
    const past = istDate(-3);
    await superAdmin.post('/api/rates', { product_id: product.id, purchase_price: 5, selling_price: 7, effective_date: past });
    expect((await admin.del(`/api/products/${product.id}`)).status).toBe(200);
    const read = await admin.get(`/api/products/${product.id}`);
    expect(read.status).toBe(200);
    expect(read.body.is_active).toBe(false);
    const dated = (await admin.get(`/api/rates?date=${past}`)).body as any[];
    expect(num(dated.find((r) => r.product_id === product.id).selling_price)).toBe(7);
  });

  test('an active product name is unique, ignoring case and spaces; a deleted product frees its name', async ({ admin, make }) => {
    const product = await make.product();
    const clash = await admin.post('/api/products', { name: `  ${String(product.name).toUpperCase()}  `, unit: 'Liters' });
    expect(clash.status).toBe(400);
    expect(clash.body.message).toBe('A product with that name already exists');

    const other = await make.product();
    const rename = await admin.put(`/api/products/${other.id}`, { name: String(product.name).toLowerCase() });
    expect(rename.status).toBe(400);
    expect(rename.body.message).toBe('A product with that name already exists');
    expect((await admin.put(`/api/products/${other.id}`, { name: other.name, unit: 'Kilograms' })).status).toBe(200);

    expect((await admin.del(`/api/products/${product.id}`)).status).toBe(200);
    const again = await admin.post('/api/products', { name: product.name, unit: 'Liters', category_id: product.category_id });
    expect(again.status).toBe(201);
    await admin.del(`/api/products/${again.body.id}`);
    // The old product cannot come back while the new one holds the name, but the new one is gone now.
    expect((await admin.put(`/api/products/${product.id}`, { is_active: true })).status).toBe(200);
    await admin.del(`/api/products/${product.id}`);
  });

  test('a deleted product cannot be switched back on while an active product holds its name', async ({ admin, make }) => {
    const old = await make.product();
    expect((await admin.del(`/api/products/${old.id}`)).status).toBe(200);
    await make.product({ name: old.name, category_id: old.category_id });

    const back = await admin.put(`/api/products/${old.id}`, { is_active: true });
    expect(back.status).toBe(400);
    expect(back.body.message).toBe('A product with that name already exists');
    expect((await admin.get(`/api/products/${old.id}`)).body.is_active).toBe(false);
  });

  test('update and delete of an unknown product are 404', async ({ admin }) => {
    expect((await admin.put('/api/products/99999999', { name: 'x' })).status).toBe(404);
    expect((await admin.del('/api/products/99999999')).status).toBe(404);
  });

  test('reorder saves positions and the list follows; bad input is refused', async ({ admin, make }) => {
    const category = await make.category();
    const a = await make.product({ category_id: category.id });
    const b = await make.product({ category_id: category.id });
    const res = await admin.patch('/api/products/reorder', { productOrders: [{ id: a.id, display_order: 9101 }, { id: b.id, display_order: 9100 }] });
    expect(res.status).toBe(200);
    const list = (await admin.get('/api/products')).body as any[];
    expect(list.find((p) => p.id === a.id).display_order).toBe(9101);
    expect(list.find((p) => p.id === b.id).display_order).toBe(9100);
    expect((await admin.patch('/api/products/reorder', { productOrders: [] })).status).toBe(400);
    expect((await admin.patch('/api/products/reorder', { productOrders: [{ id: a.id, display_order: -2 }] })).status).toBe(400);
    expect((await admin.patch('/api/products/reorder', {})).status).toBe(400);
  });

  test('a salesperson can read products but not change them', async ({ sales, make }) => {
    const product = await make.product();
    expect((await sales.get(`/api/products/${product.id}`)).status).toBe(200);
    expect((await sales.post('/api/products', { name: 'nope', unit: 'x' })).status).toBe(403);
    expect((await sales.put(`/api/products/${product.id}`, { name: 'nope' })).status).toBe(403);
    expect((await sales.del(`/api/products/${product.id}`)).status).toBe(403);
    expect((await sales.patch('/api/products/reorder', { productOrders: [{ id: product.id, display_order: 1 }] })).status).toBe(403);
  });
});

test.describe('Rates: history and rules', () => {
  test('a new rate retires the old one: exactly one current rate, both kept as history', async ({ admin, make }) => {
    const product = await make.product();
    await admin.post('/api/rates', { product_id: product.id, purchase_price: 10, selling_price: 20, effective_date: today });
    await admin.post('/api/rates', { product_id: product.id, purchase_price: 11, selling_price: 22, effective_date: today });
    const current = ((await admin.get('/api/rates')).body as any[]).filter((r) => r.product_id === product.id);
    expect(current).toHaveLength(1);
    expect(num(current[0].selling_price)).toBe(22);
    expect(current[0].profit).toBe(11);
  });

  test('a rate for an unknown product is 404; a price of zero is allowed, a negative one is not', async ({ admin, make }) => {
    const product = await make.product();
    expect((await admin.post('/api/rates', { product_id: 99999999, purchase_price: 1, selling_price: 2, effective_date: today })).status).toBe(404);
    expect((await admin.post('/api/rates', { product_id: product.id, purchase_price: 0, selling_price: 0, effective_date: today })).status).toBe(201);
    expect((await admin.post('/api/rates', { product_id: product.id, purchase_price: 1, selling_price: -2, effective_date: today })).status).toBe(400);
    expect((await admin.post('/api/rates', { product_id: product.id, purchase_price: 1, selling_price: 2, effective_date: '01-02-2026' })).status).toBe(400);
  });

  test('editing the prices updates the same row in place', async ({ admin, make }) => {
    const product = await make.product();
    const created = await admin.post('/api/rates', { product_id: product.id, purchase_price: 10, selling_price: 20, effective_date: today });
    const res = await admin.put(`/api/rates/${created.body.id}`, { selling_price: 25 });
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(created.body.id);
    expect(num(res.body.selling_price)).toBe(25);
    expect(num(res.body.purchase_price)).toBe(10);
  });

  test('changing the effective date makes a NEW current rate and keeps the old row as history (super admin)', async ({ superAdmin, make }) => {
    const product = await make.product();
    const first = await superAdmin.post('/api/rates', { product_id: product.id, purchase_price: 10, selling_price: 20, effective_date: today });
    const past = istDate(-6);
    const moved = await superAdmin.put(`/api/rates/${first.body.id}`, { effective_date: past });
    expect(moved.status).toBe(200);
    expect(moved.body.id).not.toBe(first.body.id);
    // The prices are inherited when only the date changes.
    expect(num(moved.body.selling_price)).toBe(20);
    expect(num(moved.body.purchase_price)).toBe(10);
    expect(moved.body.is_current).toBe(true);
    const current = ((await superAdmin.get('/api/rates')).body as any[]).filter((r) => r.product_id === product.id);
    expect(current.map((r) => r.id)).toEqual([moved.body.id]);
    // The first row still exists (history), just not current.
    const first2 = await superAdmin.put(`/api/rates/${first.body.id}`, { selling_price: 21 });
    expect(first2.status).toBe(200);
    expect(first2.body.is_current).toBe(false);
  });

  test('an admin who is not a super admin cannot move a rate into the past', async ({ admin, make, run }) => {
    test.skip(run.adminIsSuper, 'the configured admin is a super admin');
    const product = await make.product();
    const created = await admin.post('/api/rates', { product_id: product.id, purchase_price: 1, selling_price: 2, effective_date: today });
    const res = await admin.put(`/api/rates/${created.body.id}`, { effective_date: istDate(-2) });
    expect(res.status).toBe(403);
  });

  test('removing a rate takes it off the current sheet but keeps the row; an unknown id is 404', async ({ admin, make }) => {
    const product = await make.product();
    const created = await admin.post('/api/rates', { product_id: product.id, purchase_price: 10, selling_price: 20, effective_date: today });
    const res = await admin.del(`/api/rates/${created.body.id}`);
    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Rate removed from current sheet');
    const current = ((await admin.get('/api/rates')).body as any[]).filter((r) => r.product_id === product.id);
    expect(current).toHaveLength(0);
    expect((await admin.put(`/api/rates/${created.body.id}`, { selling_price: 30 })).status).toBe(200);
    expect((await admin.del('/api/rates/99999999')).status).toBe(404);
    expect((await admin.put('/api/rates/99999999', { selling_price: 1 })).status).toBe(404);
    expect((await admin.put('/api/rates/abc', { selling_price: 1 })).status).toBe(400);
  });

  test('a historical lookup picks the rate in force on each date; the latest effective date wins', async ({ superAdmin, make }) => {
    const product = await make.product();
    const d10 = istDate(-10);
    const d6 = istDate(-6);
    const d2 = istDate(-2);
    await superAdmin.post('/api/rates', { product_id: product.id, purchase_price: 1, selling_price: 100, effective_date: d10 });
    await superAdmin.post('/api/rates', { product_id: product.id, purchase_price: 1, selling_price: 200, effective_date: d6 });
    await superAdmin.post('/api/rates', { product_id: product.id, purchase_price: 1, selling_price: 300, effective_date: d2 });
    const on = async (date: string) =>
      num(((await superAdmin.get(`/api/rates?date=${date}`)).body as any[]).find((r) => r.product_id === product.id)?.selling_price);
    expect(await on(d10)).toBe(100);
    expect(await on(istDate(-8))).toBe(100);
    expect(await on(d6)).toBe(200);
    expect(await on(istDate(-4))).toBe(200);
    expect(await on(d2)).toBe(300);
    // The product's own default rate (price 0) is dated today and is the latest by date, so it wins today even
    // though the backdated rate is the current one: the lookup goes by effective date, not by the current flag.
    expect(await on(today)).toBe(0);
    // Before the first rate the product has none.
    expect(await on(istDate(-11))).toBeNaN();
  });

  test('a dated lookup hides the purchase price from a salesperson too', async ({ superAdmin, sales, make }) => {
    const product = await make.product();
    const d = istDate(-4);
    await superAdmin.post('/api/rates', { product_id: product.id, purchase_price: 41, selling_price: 51, effective_date: d });
    const rows = (await sales.get(`/api/rates?date=${d}`)).body as any[];
    expect(rows.find((r) => r.product_id === product.id)).toBeTruthy();
    expect(JSON.stringify(rows)).not.toContain('purchase_price');
  });

  test('only an admin writes rates', async ({ sales, make }) => {
    const product = await make.product();
    expect((await sales.post('/api/rates', { product_id: product.id, purchase_price: 1, selling_price: 2, effective_date: today })).status).toBe(403);
    expect((await sales.put('/api/rates/1', { selling_price: 2 })).status).toBe(403);
    expect((await sales.del('/api/rates/1')).status).toBe(403);
  });
});

test.describe('Rates: two rates on the same day', () => {
  test('when an earlier rate on the same day is made current again, the dated lookup and the reports use it', async ({ superAdmin, admin, make }) => {
    const product = await make.product();
    const d = istDate(-3);
    const first = await superAdmin.post('/api/rates', { product_id: product.id, purchase_price: 10, selling_price: 20, effective_date: d });
    const second = await superAdmin.post('/api/rates', { product_id: product.id, purchase_price: 12, selling_price: 30, effective_date: d });
    expect([first.status, second.status]).toEqual([201, 201]);
    const lookup = async () => ((await admin.get(`/api/rates?date=${d}`)).body as any[]).find((r) => r.product_id === product.id);
    // The newer rate wins while it is current.
    expect(num((await lookup()).selling_price)).toBe(30);

    // The admin takes the newer one out and puts the first one back: the current rate on that day wins over the newer id.
    expect((await admin.del(`/api/rates/${second.body.id}`)).status).toBe(200);
    const back = await admin.put(`/api/rates/${first.body.id}`, { is_current: true });
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    const now = await lookup();
    expect(now.id).toBe(first.body.id);
    expect(num(now.selling_price)).toBe(20);
    expect(num(now.purchase_price)).toBe(10);
  });
});

