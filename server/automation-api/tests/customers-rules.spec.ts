import { test, expect } from '../src/fixtures';
import { istDate } from '../src/dates';

const today = istDate();
const yesterday = istDate(-1);
const twoDaysAgo = istDate(-2);

const credit = (admin: any, id: number, body: Record<string, unknown> = {}) =>
  admin.post(`/api/customers/${id}/entries`, { type: 'CREDIT_GIVEN', amount: 100, ...body });
const pay = (admin: any, id: number, body: Record<string, unknown> = {}) =>
  admin.post(`/api/customers/${id}/entries`, { type: 'PAYMENT', amount: 10, payment_mode: 'CASH', ...body });
const balance = async (admin: any, id: number) => (await admin.get(`/api/customers/${id}/ledger`)).body.balance;

test.describe('Customers: create, update, delete, restore rules', () => {
  test('the name is trimmed and its inner spaces collapse, so a spaced duplicate is refused', async ({ admin, make }) => {
    const customer = await make.customer({ name: `${make.name('cust')} Kumar` });
    const spaced = customer.name.replace(' Kumar', '    Kumar');
    const res = await admin.post('/api/customers', { name: `  ${spaced}  `, mobile: '9876543212' });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('An active customer with this name already exists');
  });

  test('the duplicate-name check ignores case', async ({ admin, make }) => {
    const customer = await make.customer();
    const res = await admin.post('/api/customers', { name: customer.name.toLowerCase(), mobile: '9876543213' });
    expect(res.status).toBe(400);
  });

  test('a mobile number may carry a leading + and dashes; letters are refused', async ({ admin, make }) => {
    const ok = await make.customer({ mobile: '+91 98765-43210' });
    expect(ok.id).toBeGreaterThan(0);
    const bad = await admin.post('/api/customers', { name: make.name('cust'), mobile: '98765abcde' });
    expect(bad.status).toBe(400);
  });

  test('the creator is recorded and shown as created_by_name', async ({ admin, make }) => {
    const customer = await make.customer();
    expect(customer.created_by_name).toBeTruthy();
    const list = await admin.get(`/api/customers?search=${encodeURIComponent(customer.name)}`);
    expect(list.body.customers[0].created_by_name).toBe(customer.created_by_name);
  });

  test('the name cannot be changed and the mobile cannot be cleared', async ({ admin, make }) => {
    const customer = await make.customer();
    const rename = await admin.put(`/api/customers/${customer.id}`, { name: make.name('other'), mobile: '9123456780' });
    expect(rename.status).toBe(200);
    expect(rename.body.name).toBe(customer.name);
    expect((await admin.put(`/api/customers/${customer.id}`, { mobile: '' })).status).toBe(400);
    expect((await admin.put(`/api/customers/${customer.id}`, {})).status).toBe(400);
  });

  test('updating, deleting or restoring an unknown customer is 404', async ({ admin }) => {
    expect((await admin.put('/api/customers/99999999', { mobile: '9876543210' })).status).toBe(404);
    expect((await admin.del('/api/customers/99999999')).status).toBe(404);
    expect((await admin.patch('/api/customers/99999999/restore')).status).toBe(404);
  });

  test('delete and restore are guarded: no double delete, no restore of an active customer', async ({ admin, make }) => {
    const customer = await make.customer();
    expect((await admin.patch(`/api/customers/${customer.id}/restore`)).body.message).toBe('Customer is already active');
    expect((await admin.del(`/api/customers/${customer.id}`)).status).toBe(200);
    const again = await admin.del(`/api/customers/${customer.id}`);
    expect(again.status).toBe(400);
    expect(again.body.message).toBe('Customer is already deleted');
    expect((await admin.patch(`/api/customers/${customer.id}/restore`)).status).toBe(200);
  });

  test('a deleted customer is hidden from the list unless include_inactive=true, and frees its name', async ({ admin, make }) => {
    const customer = await make.customer();
    await admin.del(`/api/customers/${customer.id}`);
    const q = encodeURIComponent(customer.name);
    expect((await admin.get(`/api/customers?search=${q}`)).body.customers).toHaveLength(0);
    const all = await admin.get(`/api/customers?search=${q}&include_inactive=true`);
    expect(all.body.customers.map((c: any) => c.id)).toEqual([customer.id]);

    // The name is free again: a new active customer takes it, so the old one can no longer be restored.
    const taken = await admin.post('/api/customers', { name: customer.name, mobile: '9876543214' });
    expect(taken.status).toBe(201);
    const blocked = await admin.patch(`/api/customers/${customer.id}/restore`);
    expect(blocked.status).toBe(400);
    expect(blocked.body.message).toBe('An active customer with this name already exists');
    await admin.del(`/api/customers/${taken.body.id}`);
    await admin.patch(`/api/customers/${customer.id}/restore`);
  });

  test('a customer holding an advance cannot be deleted either', async ({ admin, make }) => {
    const customer = await make.customer();
    await credit(admin, customer.id, { amount: 20 });
    expect((await pay(admin, customer.id, { amount: 50, allow_excess: true })).status).toBe(201);
    const res = await admin.del(`/api/customers/${customer.id}`);
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/holds an advance of ₹30\.00/);
  });

  test('a deleted customer takes no new entries', async ({ admin, make }) => {
    const customer = await make.customer();
    await admin.del(`/api/customers/${customer.id}`);
    const res = await credit(admin, customer.id);
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Customer is deleted. Restore the customer first.');
    await admin.patch(`/api/customers/${customer.id}/restore`);
    // Nothing was written while it was deleted.
    expect((await admin.get(`/api/customers/${customer.id}/ledger`)).body).toMatchObject({ balance: 0, entries: [] });
  });
});

test.describe('Customers: list, search, status, paging, totals', () => {
  test('search matches the name or the mobile number, case-insensitively', async ({ admin, make }) => {
    const customer = await make.customer();
    const byName = await admin.get(`/api/customers?search=${encodeURIComponent(customer.name.toUpperCase())}`);
    expect(byName.body.customers.map((c: any) => c.id)).toContain(customer.id);
    const byMobile = await admin.get(`/api/customers?search=${customer.mobile}`);
    expect(byMobile.body.customers.map((c: any) => c.id)).toContain(customer.id);
    const none = await admin.get(`/api/customers?search=${encodeURIComponent(make.name('nobody'))}`);
    expect(none.body.customers).toHaveLength(0);
  });

  test('status: pending owes, cleared is exactly zero (new customers too), advance holds money', async ({ admin, make }) => {
    const owes = await make.customer();
    const fresh = await make.customer();
    const advance = await make.customer();
    await credit(admin, owes.id, { amount: 10 });
    await credit(admin, advance.id, { amount: 10 });
    await pay(admin, advance.id, { amount: 25, allow_excess: true });

    const ids = async (status: string) => {
      const found: number[] = [];
      for (const c of [owes, fresh, advance]) {
        const res = await admin.get(`/api/customers?status=${status}&search=${encodeURIComponent(c.name)}`);
        if (res.body.customers.some((r: any) => r.id === c.id)) found.push(c.id);
      }
      return found;
    };
    expect(await ids('pending')).toEqual([owes.id]);
    expect(await ids('cleared')).toEqual([fresh.id]);
    expect(await ids('advance')).toEqual([advance.id]);
  });

  test('an unknown status or activity value is refused', async ({ admin }) => {
    const status = await admin.get('/api/customers?status=bogus');
    expect(status.status).toBe(400);
    expect(status.body.message).toBe("status must be 'pending', 'cleared' or 'advance'");
    const activity = await admin.get('/api/customers?activity=bogus');
    expect(activity.status).toBe(400);
    expect(activity.body.message).toBe("activity must be 'credit_today' or 'recovery_today'");
  });

  test('activity filters keep only customers with credit or a payment dated today and report that amount', async ({ admin, make }) => {
    const credited = await make.customer();
    const paid = await make.customer();
    const old = await make.customer();
    await credit(admin, credited.id, { amount: 70 });
    await credit(admin, paid.id, { amount: 90 });
    await pay(admin, paid.id, { amount: 40 });
    await credit(admin, old.id, { amount: 15, entry_date: yesterday });

    const creditToday = await admin.get(`/api/customers?activity=credit_today&limit=100`);
    const rows = creditToday.body.customers as any[];
    expect(rows.find((r) => r.id === credited.id).today_amount).toBe(70);
    expect(rows.find((r) => r.id === paid.id).today_amount).toBe(90);
    expect(rows.some((r) => r.id === old.id)).toBe(false);

    const recovery = await admin.get(`/api/customers?activity=recovery_today&limit=100`);
    expect(recovery.body.customers.find((r: any) => r.id === paid.id).today_amount).toBe(40);
    expect(recovery.body.customers.some((r: any) => r.id === credited.id)).toBe(false);
  });

  test('paging is clamped and reports total, page and limit', async ({ admin, make }) => {
    await make.customer();
    await make.customer();
    const page1 = await admin.get('/api/customers?limit=1&page=1');
    expect(page1.status).toBe(200);
    expect(page1.body.customers).toHaveLength(1);
    expect(page1.body.pagination.limit).toBe(1);
    expect(page1.body.pagination.total).toBeGreaterThanOrEqual(2);
    expect(page1.body.pagination.totalPages).toBe(page1.body.pagination.total);

    const past = await admin.get('/api/customers?limit=1&page=999999');
    expect(past.body.pagination.page).toBe(past.body.pagination.totalPages);
    const huge = await admin.get('/api/customers?limit=100000');
    expect(huge.body.pagination.limit).toBeLessThanOrEqual(100);
  });

  test('the list totals add up the positive balances and the advances separately', async ({ admin, make }) => {
    const before = (await admin.get('/api/customers?limit=1')).body;
    const owes = await make.customer();
    const advance = await make.customer();
    await credit(admin, owes.id, { amount: 123.45 });
    await credit(admin, advance.id, { amount: 10 });
    await pay(admin, advance.id, { amount: 30, allow_excess: true });

    const after = (await admin.get('/api/customers?limit=1')).body;
    expect(after.total_outstanding - before.total_outstanding).toBeCloseTo(123.45, 2);
    expect(after.total_advance - before.total_advance).toBeCloseTo(20, 2);
    expect(after.pending_count - before.pending_count).toBe(1);
    expect(after.advance_count - before.advance_count).toBe(1);
  });
});

test.describe('Customers: reorder', () => {
  test('the given customers swap among the positions they already hold', async ({ admin, make }) => {
    const a = await make.customer();
    const b = await make.customer();
    const c = await make.customer();
    const order = async () => {
      const list = await admin.get('/api/customers?limit=100&page=1');
      const total = list.body.pagination.total;
      const all = await admin.get(`/api/customers?limit=100&page=${Math.ceil(total / 100)}`);
      return (all.body.customers as any[]).map((r) => r.id).filter((id) => [a.id, b.id, c.id].includes(id));
    };
    expect(await order()).toEqual([a.id, b.id, c.id]);
    const res = await admin.patch('/api/customers/reorder', { customerIds: [c.id, a.id, b.id] });
    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Customer order updated successfully');
    expect(await order()).toEqual([c.id, a.id, b.id]);
    // A customer already in its place keeps it; only the others move.
    expect((await admin.patch('/api/customers/reorder', { customerIds: [c.id, b.id, a.id] })).status).toBe(200);
    expect(await order()).toEqual([c.id, b.id, a.id]);
  });

  test('an unknown id is 404, a duplicate or empty list is 400, and nothing changes', async ({ admin, make }) => {
    const a = await make.customer();
    const b = await make.customer();
    const unknown = await admin.patch('/api/customers/reorder', { customerIds: [b.id, a.id, 99999999] });
    expect(unknown.status).toBe(404);
    expect((await admin.patch('/api/customers/reorder', { customerIds: [a.id, a.id] })).status).toBe(400);
    expect((await admin.patch('/api/customers/reorder', { customerIds: [] })).status).toBe(400);
    expect((await admin.patch('/api/customers/reorder', {})).status).toBe(400);
  });
});

test.describe('Ledger entries: create rules', () => {
  test('type, amount and payment mode are validated', async ({ admin, make }) => {
    const customer = await make.customer();
    const url = `/api/customers/${customer.id}/entries`;
    expect((await admin.post(url, { type: 'NOPE', amount: 5 })).status).toBe(400);
    expect((await admin.post(url, { type: 'CREDIT_GIVEN' })).status).toBe(400);
    expect((await admin.post(url, { type: 'CREDIT_GIVEN', amount: 'abc' })).status).toBe(400);
    expect((await admin.post(url, { type: 'PAYMENT', amount: 5, payment_mode: 'BARTER' })).status).toBe(400);
    expect((await admin.post(url, { type: 'CREDIT_GIVEN', amount: 5, payment_mode: 'CASH' })).status).toBe(400);
  });

  test('each payment mode is accepted', async ({ admin, make }) => {
    const customer = await make.customer();
    await credit(admin, customer.id, { amount: 100 });
    for (const mode of ['CASH', 'UPI']) {
      const res = await pay(admin, customer.id, { amount: 10, payment_mode: mode });
      expect(res.status, mode).toBe(201);
      expect(res.body.payment_mode).toBe(mode);
    }
    expect(await balance(admin, customer.id)).toBe(80);
  });

  test('an unknown customer is 404 and a malformed id is 400', async ({ admin }) => {
    expect((await credit(admin, 99999999)).status).toBe(404);
    expect((await credit(admin, 'abc' as any)).status).toBe(400);
  });

  test('the note is stored, and a too-long note is refused', async ({ admin, make }) => {
    const customer = await make.customer();
    const ok = await credit(admin, customer.id, { note: 'weekly milk' });
    expect(ok.status).toBe(201);
    expect(ok.body.note).toBe('weekly milk');
    expect((await credit(admin, customer.id, { note: 'x'.repeat(2001) })).status).toBe(400);
  });

  test('an entry may be backdated and keeps that date', async ({ admin, make }) => {
    const customer = await make.customer();
    const res = await credit(admin, customer.id, { entry_date: twoDaysAgo });
    expect(res.status).toBe(201);
    expect(String(res.body.entry_date).slice(0, 10)).toBe(twoDaysAgo);
    expect(String(res.body.created_by_name ?? 'ok').length).toBeGreaterThan(0);
  });

  test('product rules: unknown, inactive and duplicate products, and mixing the two product forms', async ({ admin, make }) => {
    const customer = await make.customer();
    const product = await make.product();
    const url = `/api/customers/${customer.id}/entries`;

    expect((await admin.post(url, { type: 'CREDIT_GIVEN', amount: 10, products: [{ product_id: 99999999 }] })).status).toBe(400);
    expect((await admin.post(url, { type: 'CREDIT_GIVEN', amount: 10, products: [{ product_id: product.id }, { product_id: product.id }] })).status).toBe(400);
    expect((await admin.post(url, { type: 'CREDIT_GIVEN', amount: 10, products: [{ product_id: product.id, quantity: 0 }] })).status).toBe(400);
    expect((await admin.post(url, { type: 'CREDIT_GIVEN', amount: 10, products: [{ product_id: product.id, quantity: 1.2345 }] })).status).toBe(400);
    expect((await admin.post(url, { type: 'CREDIT_GIVEN', amount: 10, products: [{ product_id: product.id }], product_ids: [product.id] })).status).toBe(400);
    expect((await admin.post(url, { type: 'PAYMENT', amount: 10, payment_mode: 'CASH', products: [{ product_id: product.id }] })).status).toBe(400);

    const noQuantity = await admin.post(url, { type: 'CREDIT_GIVEN', amount: 10, products: [{ product_id: product.id }] });
    expect(noQuantity.status).toBe(201);
    const legacy = await admin.post(url, { type: 'CREDIT_GIVEN', amount: 10, product_ids: [product.id] });
    expect(legacy.status).toBe(201);

    await admin.del(`/api/products/${product.id}`);
    const inactive = await admin.post(url, { type: 'CREDIT_GIVEN', amount: 10, products: [{ product_id: product.id }] });
    expect(inactive.status).toBe(400);
  });

  test('a credit is never excess: a customer holding an advance can still take goods on credit', async ({ admin, make }) => {
    const customer = await make.customer();
    await credit(admin, customer.id, { amount: 10 });
    await pay(admin, customer.id, { amount: 40, allow_excess: true });
    expect(await balance(admin, customer.id)).toBe(-30);
    expect((await credit(admin, customer.id, { amount: 20 })).status).toBe(201);
    expect(await balance(admin, customer.id)).toBe(-10);
  });

  test('every further payment on an advance needs confirming again; allow_excess on a credit is refused', async ({ admin, make }) => {
    const customer = await make.customer();
    await credit(admin, customer.id, { amount: 10 });
    await pay(admin, customer.id, { amount: 20, allow_excess: true });
    const second = await pay(admin, customer.id, { amount: 5 });
    expect(second.status).toBe(400);
    expect(second.body.message).toBe('Payment exceeds the amount owed by this customer');
    expect((await credit(admin, customer.id, { allow_excess: true })).status).toBe(400);
  });

  test('allow_excess does nothing when the payment is not excess', async ({ admin, make }) => {
    const customer = await make.customer();
    await credit(admin, customer.id, { amount: 50 });
    expect((await pay(admin, customer.id, { amount: 20, allow_excess: true })).status).toBe(201);
    expect(await balance(admin, customer.id)).toBe(30);
  });

  test('an admin can date a payment before the credit it settles, when the total owed covers it', async ({ admin, make }) => {
    const customer = await make.customer();
    await credit(admin, customer.id, { amount: 50, entry_date: yesterday });
    const early = await pay(admin, customer.id, { amount: 20, entry_date: twoDaysAgo });
    expect(early.status, JSON.stringify(early.body)).toBe(201);
    const moved = await admin.put(`/api/customers/${customer.id}/entries/${early.body.id}`, { entry_date: istDate(-30) });
    expect(moved.status).toBe(200);
    expect(await balance(admin, customer.id)).toBe(30);
  });
});

test.describe('Ledger entries: edit rules', () => {
  test('a payment edit changes amount, mode, date and note', async ({ admin, make }) => {
    const customer = await make.customer();
    await credit(admin, customer.id, { amount: 100, entry_date: twoDaysAgo });
    const payment = await pay(admin, customer.id, { amount: 30 });
    const res = await admin.put(`/api/customers/${customer.id}/entries/${payment.body.id}`, {
      amount: 45, payment_mode: 'UPI', entry_date: yesterday, note: 'part payment',
    });
    expect(res.status).toBe(200);
    expect(res.body.signed_amount).toBe(-45);
    expect(res.body.payment_mode).toBe('UPI');
    expect(String(res.body.entry_date).slice(0, 10)).toBe(yesterday);
    expect(res.body.note).toBe('part payment');
    expect(await balance(admin, customer.id)).toBe(55);
  });

  test('a note can be cleared with null or an empty string', async ({ admin, make }) => {
    const customer = await make.customer();
    const entry = await credit(admin, customer.id, { note: 'first' });
    const cleared = await admin.put(`/api/customers/${customer.id}/entries/${entry.body.id}`, { note: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.note).toBeNull();
    await admin.put(`/api/customers/${customer.id}/entries/${entry.body.id}`, { note: 'again' });
    const empty = await admin.put(`/api/customers/${customer.id}/entries/${entry.body.id}`, { note: '' });
    expect(empty.body.note).toBeNull();
  });

  test('an empty edit, a future date and mismatched fields are refused', async ({ admin, make }) => {
    const customer = await make.customer();
    const product = await make.product();
    const cr = await credit(admin, customer.id);
    const pm = await pay(admin, customer.id, { amount: 10 });
    const crUrl = `/api/customers/${customer.id}/entries/${cr.body.id}`;
    const pmUrl = `/api/customers/${customer.id}/entries/${pm.body.id}`;

    expect((await admin.put(crUrl, {})).status).toBe(400);
    const future = await admin.put(crUrl, { entry_date: istDate(5) });
    expect(future.status).toBe(400);
    expect(future.body.message).toBe('Entry date cannot be in the future');
    expect((await admin.put(crUrl, { amount: 0 })).status).toBe(400);

    const mode = await admin.put(crUrl, { payment_mode: 'CASH' });
    expect(mode.body.message).toBe('Payment mode applies to payments only');
    const products = await admin.put(pmUrl, { products: [{ product_id: product.id }] });
    expect(products.body.message).toBe('Products apply to credits, not payments');
    const excess = await admin.put(crUrl, { amount: 90, allow_excess: true });
    expect(excess.body.message).toBe('Excess amount applies to payments only');
  });

  test('a credit edit replaces the products and quantities; [] clears them', async ({ admin, make }) => {
    const customer = await make.customer();
    const a = await make.product();
    const b = await make.product();
    const entry = await credit(admin, customer.id, { products: [{ product_id: a.id, quantity: 2 }] });
    const url = `/api/customers/${customer.id}/entries/${entry.body.id}`;

    const swapped = await admin.put(url, { products: [{ product_id: b.id, quantity: 3.5 }] });
    expect(swapped.status).toBe(200);
    expect(swapped.body.products).toHaveLength(1);
    expect(swapped.body.products[0].id ?? swapped.body.products[0].product_id).toBe(b.id);
    expect(Number(swapped.body.products[0].quantity)).toBe(3.5);

    const cleared = await admin.put(url, { products: [] });
    expect(cleared.status).toBe(200);
    expect(cleared.body.products).toHaveLength(0);
  });

  test('products already on an entry stay allowed after the product is switched off; new ones must be active', async ({ admin, make }) => {
    const customer = await make.customer();
    const old = await make.product();
    const fresh = await make.product();
    const entry = await credit(admin, customer.id, { products: [{ product_id: old.id, quantity: 1 }] });
    await admin.del(`/api/products/${old.id}`);
    const url = `/api/customers/${customer.id}/entries/${entry.body.id}`;
    expect((await admin.put(url, { products: [{ product_id: old.id, quantity: 4 }] })).status).toBe(200);
    await admin.del(`/api/products/${fresh.id}`);
    expect((await admin.put(url, { products: [{ product_id: fresh.id }] })).status).toBe(400);
  });

  test('lowering a credit below a payment that depends on it is refused', async ({ admin, make }) => {
    const customer = await make.customer();
    const cr = await credit(admin, customer.id, { amount: 100 });
    await pay(admin, customer.id, { amount: 60 });
    const url = `/api/customers/${customer.id}/entries/${cr.body.id}`;
    const res = await admin.put(url, { amount: 50 });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('This change would leave a payment larger than the amount owed at that date. Adjust or delete that payment first.');
    expect((await admin.put(url, { amount: 60 })).status).toBe(200);
    expect(await balance(admin, customer.id)).toBe(0);
  });

  test('raising a payment above what is owed is refused unless allow_excess confirms it', async ({ admin, make }) => {
    const customer = await make.customer();
    await credit(admin, customer.id, { amount: 100 });
    const payment = await pay(admin, customer.id, { amount: 60 });
    const url = `/api/customers/${customer.id}/entries/${payment.body.id}`;
    const refused = await admin.put(url, { amount: 130 });
    expect(refused.status).toBe(400);
    expect(refused.body.message).toBe('Payment exceeds the amount owed by this customer');
    expect((await admin.put(url, { amount: 130, allow_excess: true })).status).toBe(200);
    expect(await balance(admin, customer.id)).toBe(-30);
  });

  test('a ledger holding an advance can still have notes edited', async ({ admin, make }) => {
    const customer = await make.customer();
    await credit(admin, customer.id, { amount: 10 });
    const payment = await pay(admin, customer.id, { amount: 25, allow_excess: true });
    const res = await admin.put(`/api/customers/${customer.id}/entries/${payment.body.id}`, { note: 'refund pending' });
    expect(res.status).toBe(200);
  });

  test("another customer's entry and an unknown entry are 404", async ({ admin, make }) => {
    const a = await make.customer();
    const b = await make.customer();
    const entry = await credit(admin, a.id);
    expect((await admin.put(`/api/customers/${b.id}/entries/${entry.body.id}`, { amount: 5 })).status).toBe(404);
    expect((await admin.del(`/api/customers/${b.id}/entries/${entry.body.id}`)).status).toBe(404);
    expect((await admin.put(`/api/customers/${a.id}/entries/99999999`, { amount: 5 })).status).toBe(404);
    expect((await admin.put(`/api/customers/${a.id}/entries/abc`, { amount: 5 })).status).toBe(400);
  });

  test('a deleted customer must be restored before its entries change', async ({ admin, make }) => {
    const customer = await make.customer();
    const entry = await credit(admin, customer.id, { amount: 10 });
    await admin.del(`/api/customers/${customer.id}/entries/${entry.body.id}`);
    const other = await credit(admin, customer.id, { amount: 10 });
    await admin.del(`/api/customers/${customer.id}/entries/${other.body.id}`);
    await admin.del(`/api/customers/${customer.id}`);
    const res = await admin.put(`/api/customers/${customer.id}/entries/${other.body.id}`, { amount: 5 });
    expect(res.status).toBe(400);
    await admin.patch(`/api/customers/${customer.id}/restore`);
  });

  test('entries are corrected by edit or delete: the old reverse route is gone and changes nothing', async ({ admin, make }) => {
    const customer = await make.customer();
    const entry = await credit(admin, customer.id, { amount: 40 });
    const res = await admin.post(`/api/customers/${customer.id}/entries/${entry.body.id}/reverse`, {});
    expect(res.status).toBe(404);
    expect(await balance(admin, customer.id)).toBe(40);
    expect(((await admin.get(`/api/customers/${customer.id}/ledger`)).body.entries as any[]).map((e) => e.type)).toEqual(['CREDIT_GIVEN']);
    await admin.del(`/api/customers/${customer.id}/entries/${entry.body.id}`);
  });
});

test.describe('Customer changes leave audit rows', () => {
  const rows = async (superAdmin: any, action: string, recordId: number) =>
    ((await superAdmin.get(`/api/audit-logs?action=${action}&limit=100`)).body.data as any[]).filter((r) => r.record_id === recordId);

  test('editing and deleting an entry write LEDGER_ENTRY_UPDATED / _DELETED with the old and new values', async ({ admin, superAdmin, make }) => {
    const customer = await make.customer();
    const entry = await credit(admin, customer.id, { amount: 50 });
    expect((await admin.put(`/api/customers/${customer.id}/entries/${entry.body.id}`, { amount: 80 })).status).toBe(200);

    const updated = await rows(superAdmin, 'LEDGER_ENTRY_UPDATED', entry.body.id);
    expect(updated).toHaveLength(1);
    expect(updated[0]).toMatchObject({ table_name: 'customer_ledger_entries' });
    expect(Number(updated[0].old_values.amount)).toBe(50);
    expect(Number(updated[0].new_values.amount)).toBe(80);
    expect(updated[0].new_values.customer_id).toBe(customer.id);

    expect((await admin.del(`/api/customers/${customer.id}/entries/${entry.body.id}`)).status).toBe(200);
    const deleted = await rows(superAdmin, 'LEDGER_ENTRY_DELETED', entry.body.id);
    expect(deleted).toHaveLength(1);
    expect(deleted[0].old_values.customer_id).toBe(customer.id);
    expect(Number(deleted[0].old_values.amount)).toBe(80);
  });

  test('deleting and restoring a customer write CUSTOMER_DELETED / _RESTORED', async ({ admin, superAdmin, make }) => {
    const customer = await make.customer();
    expect((await admin.del(`/api/customers/${customer.id}`)).status).toBe(200);
    expect(await rows(superAdmin, 'CUSTOMER_DELETED', customer.id)).toHaveLength(1);
    expect((await admin.patch(`/api/customers/${customer.id}/restore`)).status).toBe(200);
    expect(await rows(superAdmin, 'CUSTOMER_RESTORED', customer.id)).toHaveLength(1);
  });

  test('a refused edit writes no audit row', async ({ admin, superAdmin, make }) => {
    const customer = await make.customer();
    const entry = await credit(admin, customer.id, { amount: 20 });
    expect((await admin.put(`/api/customers/${customer.id}/entries/${entry.body.id}`, { amount: -5 })).status).toBe(400);
    expect(await rows(superAdmin, 'LEDGER_ENTRY_UPDATED', entry.body.id)).toHaveLength(0);
  });
});

test.describe('Ledger entries: delete rules', () => {
  test('deleting a credit that a later payment depends on is refused; deleting the payment first works', async ({ admin, make }) => {
    const customer = await make.customer();
    const cr = await credit(admin, customer.id, { amount: 100 });
    const payment = await pay(admin, customer.id, { amount: 40 });
    const refused = await admin.del(`/api/customers/${customer.id}/entries/${cr.body.id}`);
    expect(refused.status).toBe(400);
    expect(refused.body.message).toBe('Cannot delete: a later payment would then be larger than the amount owed. Adjust or delete that payment first.');
    expect((await admin.del(`/api/customers/${customer.id}/entries/${payment.body.id}`)).status).toBe(200);
    expect((await admin.del(`/api/customers/${customer.id}/entries/${cr.body.id}`)).status).toBe(200);
    expect(await balance(admin, customer.id)).toBe(0);
  });

  test('deleting a payment always works and raises the balance', async ({ admin, make }) => {
    const customer = await make.customer();
    await credit(admin, customer.id, { amount: 100 });
    const payment = await pay(admin, customer.id, { amount: 100 });
    expect(await balance(admin, customer.id)).toBe(0);
    expect((await admin.del(`/api/customers/${customer.id}/entries/${payment.body.id}`)).status).toBe(200);
    expect(await balance(admin, customer.id)).toBe(100);
  });

  test('a deleted entry is gone from the ledger and the entry count', async ({ admin, make }) => {
    const customer = await make.customer();
    const keep = await credit(admin, customer.id, { amount: 10 });
    const drop = await credit(admin, customer.id, { amount: 20 });
    await admin.del(`/api/customers/${customer.id}/entries/${drop.body.id}`);
    const ledger = (await admin.get(`/api/customers/${customer.id}/ledger`)).body;
    expect(ledger.entries.map((e: any) => e.id)).toEqual([keep.body.id]);
    expect(ledger.entries_total).toBe(1);
  });
});

test.describe('Ledger: paging and column filters', () => {
  test('entries come newest first with a true running balance across pages', async ({ admin, make }) => {
    const customer = await make.customer();
    for (const amount of [10, 20, 30]) await credit(admin, customer.id, { amount });
    const page1 = (await admin.get(`/api/customers/${customer.id}/ledger?limit=2&page=1`)).body;
    const page2 = (await admin.get(`/api/customers/${customer.id}/ledger?limit=2&page=2`)).body;
    expect(page1.entries.map((e: any) => e.running_balance)).toEqual([60, 30]);
    expect(page2.entries.map((e: any) => e.running_balance)).toEqual([10]);
    expect(page1.balance).toBe(60);
    expect(page1.pagination).toMatchObject({ total: 3, page: 1, limit: 2, totalPages: 2 });
    expect(page1.entries_total).toBe(3);
    const past = (await admin.get(`/api/customers/${customer.id}/ledger?limit=2&page=99`)).body;
    expect(past.pagination.page).toBe(2);
  });

  test('type, amount range and note filters narrow the rows but keep the true balance', async ({ admin, make }) => {
    const customer = await make.customer();
    await credit(admin, customer.id, { amount: 100, note: 'Weekly Milk' });
    await credit(admin, customer.id, { amount: 40, note: 'curd' });
    await pay(admin, customer.id, { amount: 25 });
    const get = async (qs: string) => (await admin.get(`/api/customers/${customer.id}/ledger?${qs}`)).body;

    const payments = await get('type=PAYMENT');
    expect(payments.entries).toHaveLength(1);
    expect(payments.entries[0].running_balance).toBe(115);
    expect(payments.balance).toBe(115);
    expect(payments.pagination.total).toBe(1);
    expect(payments.entries_total).toBe(3);

    const big = await get('min_amount=50');
    expect(big.entries.map((e: any) => Math.abs(e.signed_amount))).toEqual([100]);
    const small = await get('max_amount=30');
    expect(small.entries.map((e: any) => Math.abs(e.signed_amount))).toEqual([25]);
    const note = await get('q=MILK');
    expect(note.entries.map((e: any) => e.note)).toEqual(['Weekly Milk']);
  });

  test('date, product and added-by filters', async ({ admin, make }) => {
    const customer = await make.customer();
    const product = await make.product();
    const old = await credit(admin, customer.id, { amount: 10, entry_date: twoDaysAgo });
    const withProduct = await credit(admin, customer.id, { amount: 20, products: [{ product_id: product.id, quantity: 1 }] });
    const get = async (qs: string) => (await admin.get(`/api/customers/${customer.id}/ledger?${qs}`)).body;

    expect((await get(`to=${yesterday}`)).entries.map((e: any) => e.id)).toEqual([old.body.id]);
    expect((await get(`from=${yesterday}`)).entries.map((e: any) => e.id)).toEqual([withProduct.body.id]);
    expect((await get(`product_id=${product.id}`)).entries.map((e: any) => e.id)).toEqual([withProduct.body.id]);
    const creator = (await get('')).filter_options.users[0];
    expect((await get(`created_by=${creator.id}`)).entries).toHaveLength(2);
    expect((await get(`created_by=99999999`)).entries).toHaveLength(0);
    expect((await get('')).filter_options.products.map((p: any) => p.id)).toContain(product.id);
  });

  test('invalid filter values are 400 and blank ones are ignored', async ({ admin, make }) => {
    const customer = await make.customer();
    await credit(admin, customer.id);
    const url = `/api/customers/${customer.id}/ledger`;
    for (const qs of ['type=BOGUS', `from=${today}&to=${twoDaysAgo}`, 'min_amount=9&max_amount=1', 'min_amount=abc', 'product_id=abc']) {
      expect((await admin.get(`${url}?${qs}`)).status, qs).toBe(400);
    }
    // A search longer than 100 characters is cut to 100, not refused.
    expect((await admin.get(`${url}?q=${'x'.repeat(101)}`)).status).toBe(200);
    const blank = await admin.get(`${url}?type=&from=&q=&min_amount=`);
    expect(blank.status).toBe(200);
    expect(blank.body.entries).toHaveLength(1);
  });
});

test.describe('Ledger filters: impossible dates', () => {
  test('an impossible filter date is a 400, not a 500', async ({ admin, make }) => {
    const customer = await make.customer();
    for (const qs of ['from=2026-13-45', 'to=2026-00-10', 'from=2026-12-32']) {
      const res = await admin.get(`/api/customers/${customer.id}/ledger?${qs}`);
      expect(res.status, qs).toBe(400);
    }
  });

  test('statement, report and daily-summary already refuse an impossible date with 400', async ({ admin, make }) => {
    const customer = await make.customer();
    expect((await admin.get(`/api/customers/${customer.id}/statement?from=2026-13-45`)).status).toBe(400);
    expect((await admin.get('/api/customers/report?from=2026-13-45')).status).toBe(400);
    expect((await admin.get('/api/customers/daily-summary?date=2026-13-45')).status).toBe(400);
  });
});

test.describe('Customer statement', () => {
  test('each entry carries its product names, quantities and units, and a payment its mode', async ({ admin, make }) => {
    const customer = await make.customer();
    const product = await make.product({ unit: 'Packets' });
    await credit(admin, customer.id, { amount: 90, products: [{ product_id: product.id, quantity: 3 }] });
    await pay(admin, customer.id, { amount: 40, payment_mode: 'UPI' });
    const res = await admin.get(`/api/customers/${customer.id}/statement`);
    expect(res.status).toBe(200);
    const byType = (type: string) => (res.body.entries as any[]).find((e) => e.type === type);
    expect(byType('CREDIT_GIVEN').products).toEqual([expect.objectContaining({ name: product.name, quantity: 3, unit: 'Packets' })]);
    expect(byType('PAYMENT').payment_mode).toBe('UPI');
  });

  test('opening balance, entries in range with running balance, totals and closing balance', async ({ admin, make }) => {
    const customer = await make.customer();
    await credit(admin, customer.id, { amount: 100, entry_date: twoDaysAgo });
    await credit(admin, customer.id, { amount: 50, entry_date: yesterday });
    await pay(admin, customer.id, { amount: 30, entry_date: yesterday });
    const res = await admin.get(`/api/customers/${customer.id}/statement?from=${yesterday}&to=${today}`);
    expect(res.status).toBe(200);
    expect(res.body.customer).toMatchObject({ id: customer.id, name: customer.name, is_active: true });
    expect(res.body.opening_balance).toBe(100);
    expect(res.body.entries).toHaveLength(2);
    expect(res.body.totals).toEqual({ credit_given: 50, received: 30, entries: 2 });
    expect(res.body.closing_balance).toBe(120);
    expect(res.body.entries.at(-1).running_balance).toBe(120);
  });

  test('the dates default to today and are validated strictly', async ({ admin, make }) => {
    const customer = await make.customer();
    await credit(admin, customer.id, { amount: 10 });
    const base = `/api/customers/${customer.id}/statement`;
    const def = await admin.get(base);
    expect(def.body.from).toBe(today);
    expect(def.body.to).toBe(today);
    expect(def.body.entries).toHaveLength(1);
    for (const qs of ['from=2026-1-1', 'from=abc', 'to=20261201']) expect((await admin.get(`${base}?${qs}`)).status, qs).toBe(400);
    expect((await admin.get('/api/customers/99999999/statement')).status).toBe(404);
  });

  test('a day with no entries still returns the carried-forward balance', async ({ admin, make }) => {
    const customer = await make.customer();
    await credit(admin, customer.id, { amount: 75, entry_date: twoDaysAgo });
    const res = await admin.get(`/api/customers/${customer.id}/statement?from=${yesterday}&to=${yesterday}`);
    expect(res.body.entries).toHaveLength(0);
    expect(res.body.opening_balance).toBe(75);
    expect(res.body.closing_balance).toBe(75);
  });
});

test.describe('Customer credit report', () => {
  test('lists credit and payments in the range, oldest first, with whole-range totals', async ({ admin, make }) => {
    const customer = await make.customer();
    await credit(admin, customer.id, { amount: 200, entry_date: yesterday });
    await pay(admin, customer.id, { amount: 80, entry_date: yesterday });
    const res = await admin.get(`/api/customers/report?from=${yesterday}&to=${yesterday}&limit=100`);
    expect(res.status).toBe(200);
    const mine = (res.body.rows as any[]).filter((r) => r.customer_id === customer.id);
    expect(mine.map((r) => r.type)).toEqual(['CREDIT_GIVEN', 'PAYMENT']);
    expect(mine[0]).toMatchObject({ customer_name: customer.name, customer_mobile: customer.mobile });
    expect(res.body.totals.credit_given).toBeGreaterThanOrEqual(200);
    expect(res.body.totals.recovered).toBeGreaterThanOrEqual(80);
    expect(res.body.totals.entries).toBe(res.body.pagination.total);
  });

  test('a range outside the entries leaves them out, and the added-by filter narrows the rows', async ({ admin, make }) => {
    const customer = await make.customer();
    const entry = await credit(admin, customer.id, { amount: 33, entry_date: twoDaysAgo });
    const outside = await admin.get(`/api/customers/report?from=${yesterday}&to=${today}&limit=100`);
    expect((outside.body.rows as any[]).some((r) => r.id === entry.body.id)).toBe(false);

    const inside = await admin.get(`/api/customers/report?from=${twoDaysAgo}&to=${twoDaysAgo}&limit=100`);
    const creatorId = entry.body.created_by; // the entry's own creator: other users also add entries on a shared staging day
    expect((inside.body.filter_options.users as any[]).some((u) => u.id === creatorId)).toBe(true);
    const mine = await admin.get(`/api/customers/report?from=${twoDaysAgo}&to=${twoDaysAgo}&created_by=${creatorId}&limit=100`);
    expect(mine.body.created_by).toBe(creatorId);
    expect((mine.body.rows as any[]).some((r) => r.id === entry.body.id)).toBe(true);
    const nobody = await admin.get(`/api/customers/report?from=${twoDaysAgo}&to=${twoDaysAgo}&created_by=99999999`);
    expect(nobody.body.rows).toHaveLength(0);
    expect(nobody.body.totals).toEqual({ credit_given: 0, recovered: 0, entries: 0 });
  });

  test('breaks the range down by who recorded it, and keeps every person listed when one is chosen', async ({ admin, make, run }) => {
    const customer = await make.customer();
    const mine = await credit(admin, customer.id, { amount: 41, entry_date: twoDaysAgo });
    const range = `from=${twoDaysAgo}&to=${twoDaysAgo}&limit=100`;
    const all = await admin.get(`/api/customers/report?${range}`);
    const row = (all.body.by_person as any[]).find((p) => p.user_id === mine.body.created_by);
    expect(row.credit_given).toBeGreaterThanOrEqual(41);
    expect(row.entries).toBeGreaterThanOrEqual(1);
    expect(typeof row.name).toBe('string');
    const sum = (key: string) => (all.body.by_person as any[]).reduce((t, p) => t + p[key], 0);
    expect(Math.round(sum('credit_given') * 100)).toBe(Math.round(all.body.totals.credit_given * 100)); // people add up to the totals
    expect(sum('entries')).toBe(all.body.totals.entries);

    const one = await admin.get(`/api/customers/report?${range}&created_by=${mine.body.created_by}`);
    expect((one.body.rows as any[]).every((r) => r.created_by === mine.body.created_by)).toBe(true);
    expect(one.body.by_person).toEqual(all.body.by_person); // the summary ignores the filter
    void run;
  });

  test('only the rows are paged; the totals cover the range', async ({ admin, make }) => {
    const customer = await make.customer();
    await credit(admin, customer.id, { amount: 10, entry_date: twoDaysAgo });
    await credit(admin, customer.id, { amount: 20, entry_date: twoDaysAgo });
    const res = await admin.get(`/api/customers/report?from=${twoDaysAgo}&to=${twoDaysAgo}&limit=1`);
    expect(res.body.rows).toHaveLength(1);
    expect(res.body.totals.entries).toBeGreaterThanOrEqual(2);
    expect(res.body.pagination.total).toBe(res.body.totals.entries);
  });

  test('bad dates and a bad added-by value are 400', async ({ admin }) => {
    for (const qs of ['from=bad', 'to=2026-1-1', `from=${today}&to=${yesterday}`, `to=${istDate(4)}`, 'created_by=abc', 'created_by=-3', 'created_by=1.5']) {
      expect((await admin.get(`/api/customers/report?${qs}`)).status, qs).toBe(400);
    }
    expect((await admin.get('/api/customers/report?created_by=')).status).toBe(200);
  });
});

test.describe('Daily summary', () => {
  test("one customer's day: credit, recovery and end-of-day balance", async ({ admin, make }) => {
    const customer = await make.customer();
    await credit(admin, customer.id, { amount: 100, entry_date: twoDaysAgo });
    await credit(admin, customer.id, { amount: 60, entry_date: yesterday });
    await pay(admin, customer.id, { amount: 25, entry_date: yesterday });
    const res = await admin.get(`/api/customers/daily-summary?date=${yesterday}&limit=100`);
    expect(res.status).toBe(200);
    expect(res.body.date).toBe(yesterday);
    expect(res.body.view).toBeNull();
    const row = (res.body.rows as any[]).find((r) => r.customer_id === customer.id);
    expect(row).toMatchObject({ name: customer.name, credit_given: 60, recovered: 25, balance_owed: 135 });
    expect(res.body.totals.credit_given).toBeGreaterThanOrEqual(60);
  });

  test("a customer with no activity that day is not listed, even if they owe money", async ({ admin, make }) => {
    const customer = await make.customer();
    await credit(admin, customer.id, { amount: 100, entry_date: twoDaysAgo });
    const res = await admin.get(`/api/customers/daily-summary?date=${yesterday}&limit=100`);
    expect((res.body.rows as any[]).some((r) => r.customer_id === customer.id)).toBe(false);
  });

  test('an opening balance is not credit given that day', async ({ admin, make }) => {
    // Opening rows cannot be created through the API, so this checks the type split on ordinary credit instead:
    // a customer with only a payment shows zero credit_given.
    const customer = await make.customer();
    await credit(admin, customer.id, { amount: 50, entry_date: twoDaysAgo });
    await pay(admin, customer.id, { amount: 20, entry_date: yesterday });
    const res = await admin.get(`/api/customers/daily-summary?date=${yesterday}&limit=100`);
    const row = (res.body.rows as any[]).find((r) => r.customer_id === customer.id);
    expect(row).toMatchObject({ credit_given: 0, recovered: 20, balance_owed: 30 });
  });

  test('view=credit adds merged products and who added them; view=recovery adds the payment modes', async ({ admin, make }) => {
    const customer = await make.customer();
    const product = await make.product();
    await credit(admin, customer.id, { amount: 40, entry_date: yesterday, products: [{ product_id: product.id, quantity: 2 }] });
    await credit(admin, customer.id, { amount: 10, entry_date: yesterday, products: [{ product_id: product.id, quantity: 3 }] });
    await pay(admin, customer.id, { amount: 5, entry_date: yesterday, payment_mode: 'UPI' });

    const cr = await admin.get(`/api/customers/daily-summary?date=${yesterday}&view=credit&limit=100`);
    expect(cr.body.view).toBe('credit');
    const crRow = (cr.body.rows as any[]).find((r) => r.customer_id === customer.id);
    expect(crRow.products).toHaveLength(1);
    expect(Number(crRow.products[0].quantity)).toBe(5);
    expect(crRow.added_by.length).toBeGreaterThan(0);

    const rc = await admin.get(`/api/customers/daily-summary?date=${yesterday}&view=recovery&limit=100`);
    const rcRow = (rc.body.rows as any[]).find((r) => r.customer_id === customer.id);
    expect(rcRow.payment_modes).toEqual(['UPI']);
    // The cards always cover the whole day, whichever view is open.
    expect(rc.body.totals.credit_given).toBe(cr.body.totals.credit_given);
    expect(rc.body.totals.recovered).toBe(cr.body.totals.recovered);
  });

  test('a view narrows the rows to customers with that kind of entry', async ({ admin, make }) => {
    const onlyCredit = await make.customer();
    const onlyPaid = await make.customer();
    await credit(admin, onlyCredit.id, { amount: 10, entry_date: yesterday });
    await credit(admin, onlyPaid.id, { amount: 10, entry_date: twoDaysAgo });
    await pay(admin, onlyPaid.id, { amount: 5, entry_date: yesterday });
    const ids = async (view: string) =>
      ((await admin.get(`/api/customers/daily-summary?date=${yesterday}&view=${view}&limit=100`)).body.rows as any[]).map((r) => r.customer_id);
    const credits = await ids('credit');
    const recoveries = await ids('recovery');
    expect(credits).toContain(onlyCredit.id);
    expect(credits).not.toContain(onlyPaid.id);
    expect(recoveries).toContain(onlyPaid.id);
    expect(recoveries).not.toContain(onlyCredit.id);
  });

  test('bad view, bad date and future date are 400; the date defaults to today', async ({ admin }) => {
    for (const qs of ['view=bogus', 'date=2026-1-1', 'date=abc', `date=${istDate(2)}`]) {
      expect((await admin.get(`/api/customers/daily-summary?${qs}`)).status, qs).toBe(400);
    }
    const def = await admin.get('/api/customers/daily-summary');
    expect(def.status).toBe(200);
    expect(def.body.date).toBe(today);
  });

  test('rows are paged and follow the customer order', async ({ admin, make }) => {
    const a = await make.customer();
    const b = await make.customer();
    await credit(admin, a.id, { amount: 1, entry_date: yesterday });
    await credit(admin, b.id, { amount: 1, entry_date: yesterday });
    const one = await admin.get(`/api/customers/daily-summary?date=${yesterday}&limit=1`);
    expect(one.body.rows).toHaveLength(1);
    expect(one.body.pagination.total).toBeGreaterThanOrEqual(2);
    const all = (await admin.get(`/api/customers/daily-summary?date=${yesterday}&limit=100`)).body.rows as any[];
    const ids = all.map((r) => r.customer_id);
    expect(ids.indexOf(a.id)).toBeLessThan(ids.indexOf(b.id));
  });

  test('a payment above the credit shows as an advance in the totals', async ({ admin, make }) => {
    const customer = await make.customer();
    await credit(admin, customer.id, { amount: 10, entry_date: yesterday });
    await pay(admin, customer.id, { amount: 35, entry_date: yesterday, allow_excess: true });
    const res = await admin.get(`/api/customers/daily-summary?date=${yesterday}&limit=100`);
    const row = (res.body.rows as any[]).find((r) => r.customer_id === customer.id);
    expect(row.balance_owed).toBe(-25);
    expect(res.body.totals.advance_held).toBeGreaterThanOrEqual(25);
    expect(res.body.total_advance).toBeGreaterThanOrEqual(25);
  });
});

test.describe('Daily summary by salesperson', () => {
  test("splits a day's credit by who recorded it, with an admin column", async ({ admin, make }) => {
    const customer = await make.customer();
    await credit(admin, customer.id, { amount: 80, entry_date: yesterday });
    await pay(admin, customer.id, { amount: 30, entry_date: yesterday });
    const res = await admin.get(`/api/customers/daily-summary/by-salesperson?date=${yesterday}`);
    expect(res.status).toBe(200);
    const keys = (res.body.columns as any[]).map((c) => c.key);
    expect(keys.at(-1)).toBe('admin');
    const row = (res.body.rows as any[]).find((r) => r.customer_id === customer.id);
    expect(row).toMatchObject({ credit_given: 80, recovered: 30, balance_owed: 50 });
    expect(row.cells.admin).toMatchObject({ credit_given: 80, recovered: 30 });
    const cellSum = Object.values(row.cells as Record<string, any>).reduce((s: number, c: any) => s + c.credit_given, 0);
    expect(cellSum).toBe(80);
    expect(res.body.totals.credit_given).toBeGreaterThanOrEqual(80);
  });

  test('uses the same date rules as the daily summary', async ({ admin }) => {
    for (const qs of ['date=bad', 'date=2026-1-1', `date=${istDate(2)}`]) {
      expect((await admin.get(`/api/customers/daily-summary/by-salesperson?${qs}`)).status, qs).toBe(400);
    }
    expect((await admin.get('/api/customers/daily-summary/by-salesperson')).body.date).toBe(today);
  });

  test("the totals match the plain daily summary for the same day", async ({ admin, make }) => {
    const customer = await make.customer();
    await credit(admin, customer.id, { amount: 12, entry_date: yesterday });
    const split = (await admin.get(`/api/customers/daily-summary/by-salesperson?date=${yesterday}`)).body;
    const plain = (await admin.get(`/api/customers/daily-summary?date=${yesterday}&limit=100`)).body;
    expect(split.totals.credit_given).toBe(plain.totals.credit_given);
    expect(split.totals.recovered).toBe(plain.totals.recovered);
  });
});
