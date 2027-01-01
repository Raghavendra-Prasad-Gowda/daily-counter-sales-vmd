'use strict';

/**
 * The current rate sheet keeps today's price until a scheduled one's day, and a login reveals nothing
 * about an account without its password. Live behaviour: automation-api (regression-gaps, auth).
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');
const { bearer } = require('../helpers/fixtures');
const { toRateSheet } = require('../../utils/ratesHelper');

const { test, ctx, makeAdminToken } = setupSuite();

const row = (id, productId, date) => ({
  id, product_id: productId, purchase_price: 1, selling_price: id, effective_date: new Date(`${date}T00:00:00Z`), is_current: true,
});

test('toRateSheet keeps the latest price in force, plus every scheduled one', () => {
  const sheet = toRateSheet([row(1, 7, '2020-01-01'), row(2, 7, '2021-01-01'), row(3, 7, '2099-01-01'), row(5, 8, '2020-01-01'), row(4, 8, '2020-01-01')]);
  expect(sheet.map((r) => [r.id, r.is_scheduled])).toEqual([[2, false], [3, true], [5, false]]);
});

test('GET /api/rates marks a scheduled price and leaves out a replaced one', async ({ request }) => {
  ctx.mockPrisma.rateSheet.findMany.mockResolvedValue([row(1, 7, '2020-01-01'), row(2, 7, '2021-01-01'), row(3, 7, '2099-01-01')]);
  const res = await request.get('/api/rates', { headers: bearer(makeAdminToken()) });
  expect((await res.json()).map((r) => [r.id, r.is_scheduled])).toEqual([[2, false], [3, true]]);
});

for (const [name, effectiveDate, bound] of [
  ['a price for today leaves scheduled ones waiting', undefined, 'lt'],
  ['a scheduled price leaves today\'s in force', '2099-01-01', 'gte'],
]) {
  test(`POST /api/rates: ${name}`, async ({ request }) => {
    let replaced;
    ctx.mockPrisma.product.findUnique.mockResolvedValue({ id: 7 });
    ctx.mockPrisma.rateSheet.findFirst = async () => null;
    ctx.mockPrisma.rateSheet.updateMany.mockImplementation(async (args) => { replaced = args.where; return { count: 0 }; });
    ctx.mockPrisma.rateSheet.create.mockImplementation(async ({ data }) => ({ id: 9, ...data }));
    ctx.mockPrisma.$transaction.mockImplementation(async (fn) => fn(ctx.mockPrisma));
    const today = require('../../utils/indiaDate').getIndiaDate();
    const res = await request.post('/api/rates', {
      headers: bearer(makeAdminToken()),
      data: { product_id: 7, purchase_price: 1, selling_price: 2, effective_date: effectiveDate ?? today },
    });
    expect(res.status()).toBe(201);
    expect(Object.keys(replaced.effective_date)).toEqual([bound]);
  });
}

for (const [name, date, sweeps] of [['today\'s price also retires the ones it replaced', '2021-01-01', 1], ['a scheduled price removes only itself', '2099-01-01', 0]]) {
  test(`DELETE /api/rates/:id: removing ${name}`, async ({ request }) => {
    let swept = 0;
    ctx.mockPrisma.rateSheet.update.mockResolvedValue(row(2, 7, date));
    ctx.mockPrisma.rateSheet.updateMany.mockImplementation(async () => { swept += 1; return { count: 1 }; });
    ctx.mockPrisma.$transaction.mockImplementation(async (fn) => fn(ctx.mockPrisma));
    const res = await request.delete('/api/rates/2', { headers: bearer(makeAdminToken()) });
    expect(res.status()).toBe(200);
    expect(swept).toBe(sweeps);
  });
}

for (const [name, user] of [['an unknown user', null], ['an inactive account', { id: 3, username: 'gone', is_active: false, password_hash: '$2b$10$abcdefghijklmnopqrstuuWQ0cQ5nJ8yVnZc1uYy1Jr1zH0b8Yt2' }]]) {
  test(`POST /api/auth/login: a wrong password for ${name} gets the same answer`, async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(user);
    const res = await request.post('/api/auth/login', { data: { username: 'gone', password: 'not-the-password' } });
    expect(res.status()).toBe(401);
    expect((await res.json()).message).toBe('Invalid username or password');
  });
}
