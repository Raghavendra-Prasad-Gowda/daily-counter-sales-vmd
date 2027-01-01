'use strict';

/** The cards reach Slack from real requests: errors, crashes, audit records and stock saves. */

const { expect } = require('@playwright/test');
const jwt = require('jsonwebtoken');
const { setupSuite } = require('../helpers/test-setup');

const WEBHOOK = 'https://hooks.slack.test/T000/B000/XXXX';
const { test, ctx, makeAdminToken, makeSalespersonToken } = setupSuite({}, {
  env: { SLACK_ERROR_ALERTS_ENABLED: 'true', SLACK_ALERT_WEBHOOK_URL: WEBHOOK },
});

const RealFetch = global.fetch;
let posts;
test.beforeEach(() => {
  posts = [];
  global.fetch = async (url, init) => {
    posts.push({ url, text: init.body });
    return { ok: true, status: 200, text: async () => 'ok' };
  };
});
test.afterEach(() => { global.fetch = RealFetch; });

const cards = (title) => posts.filter((p) => p.text.includes(title));
const posted = (title) => expect.poll(() => cards(title).length, { timeout: 5000 }).toBeGreaterThan(0);
const bearer = (token) => ({ Authorization: `Bearer ${token}` });

test('a failed request posts an error card', async ({ request }) => {
  expect((await request.get('/api/users')).status()).toBe(403);
  await posted('403 GET /api/users');
  expect(posts[0].url).toBe(WEBHOOK);
});

test('a crash report is accepted without a session and posted', async ({ request }) => {
  const res = await request.post('/api/errors/client', { data: { message: 'Uncaught error: boom', page: '/rates' } });
  expect(res.status()).toBe(200);
  await posted('Frontend crash');
  expect(cards('Frontend crash')[0].text).toContain('Not signed in');
});

test('a crash report names the signed-in user, whether the token is a header or a cookie', async ({ request }) => {
  ctx.mockPrisma.user.findUnique.mockResolvedValue({ username: 'ravi' });
  const token = makeSalespersonToken();
  const header = await request.post('/api/errors/client', { headers: bearer(token), data: { message: 'from header' } });
  const cookie = await request.post('/api/errors/client', { headers: { Cookie: `token=${token}` }, data: { message: 'from cookie' } });
  expect([header.status(), cookie.status()]).toEqual([200, 200]); // no CSRF refusal for the beacon
  await posted('from cookie');
  expect(cards('from cookie')[0].text).toContain('ravi');
});

test('a pending MFA token or a bad token reports anonymously; bad input is refused', async ({ request }) => {
  const pending = jwt.sign({ id: 1, mfaPending: true }, 'test-secret-for-ci');
  expect((await request.post('/api/errors/client', { headers: bearer(pending), data: { message: 'pending' } })).status()).toBe(200);
  expect((await request.post('/api/errors/client', { headers: bearer('junk'), data: { message: 'junk' } })).status()).toBe(200);
  expect((await request.post('/api/errors/client', { data: {} })).status()).toBe(400);
  expect((await request.post('/api/errors/client', { data: { message: 'x'.repeat(2001) } })).status()).toBe(400);
  await posted('junk');
  expect(cards('junk')[0].text).toContain('Not signed in');
});

test('a risky audit record posts a card without Loki', async ({ request }) => {
  ctx.mockPrisma.appSettings.upsert.mockResolvedValue({});
  ctx.mockPrisma.$transaction.mockResolvedValue([]);
  ctx.mockPrisma.user.findUnique.mockResolvedValue({ username: 'boss', role: 'admin' });
  const res = await request.put('/api/settings/app', { headers: bearer(makeAdminToken()), data: { shopName: 'VMD' } });
  expect(res.status()).toBe(200);
  await posted('App settings changed');
  expect(cards('App settings changed')[0].text).toContain('shopName');
});

test('wiping saved stock posts a card', async ({ request }) => {
  const db = ctx.mockPrisma;
  db.user.findUnique.mockResolvedValue({ username: 'boss', role: 'admin', shift: null });
  db.product.findMany.mockResolvedValue([{ id: 1, name: 'Milk' }]);
  db.dailyInventory.findMany.mockResolvedValue([{ product_id: 1, stock_5am: 20, night_stock: 0 }]);
  db.dailyInventory.groupBy.mockResolvedValue([]);
  db.dailyInventory.upsert.mockResolvedValue({ product_id: 1, stock_5am: 0, stock_12pm: 0, stock_3pm: 0, route_return: 0, night_stock: 0, total_stock: 0, remaining: 0 });
  db.$transaction.mockImplementation((fn) => fn(db));
  const res = await request.post('/api/inventory/daily', {
    headers: bearer(makeAdminToken()), data: { date: '2026-04-03', items: [{ product_id: 1, stock_received: 0 }] },
  });
  expect(res.status()).toBe(200);
  await posted('Saved stock received wiped');
});

test('five wrong passwords on one account post one card', async ({ request }) => {
  ctx.mockPrisma.user.findUnique.mockResolvedValue(null);
  for (let i = 0; i < 5; i += 1) {
    expect((await request.post('/api/auth/login', { data: { username: 'intruder', password: 'nope-nope' } })).status()).toBe(401);
  }
  await posted('5 failed sign-ins in 10 minutes');
  const found = cards('5 failed sign-ins in 10 minutes');
  expect(found).toHaveLength(1);
  expect(found[0].text).toContain('intruder');
});
