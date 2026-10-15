'use strict';

/**
 * Slack notifications — events fire for real actions and never break requests.
 *
 * global.fetch is stubbed (the app runs in-process), so no network is touched.
 * SLACK_WEBHOOK_URL / APP_URL are scoped to this suite via setupSuite's env
 * option (they must be set before the app modules load, and are restored
 * afterwards so other specs never see them).
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');
const { installFakeDb, standardSeed } = require('../helpers/fake-db');

const HOOK = 'http://slack.test/hook';
const { test, ctx, makeAdminToken, makeToken } = setupSuite({}, {
  env: { SLACK_WEBHOOK_URL: HOOK, APP_URL: 'https://app.example.test' },
});

const D = '2026-04-03';
const originalFetch = global.fetch;
let posted;
let hookStatus;

const adminAuth = () => ({ Authorization: `Bearer ${makeAdminToken()}` });
const auth = (id) => ({ Authorization: `Bearer ${makeToken(id, 'salesperson')}` });

test.afterAll(() => {
  global.fetch = originalFetch;
});

test.beforeEach(() => {
  posted = [];
  hookStatus = 200;
  global.fetch = async (url, opts) => {
    if (url !== HOOK) return originalFetch(url, opts);
    posted.push(JSON.parse(opts.body));
    return { ok: hookStatus < 400, status: hookStatus, text: async () => 'webhook says no' };
  };
  installFakeDb(ctx.mockPrisma, standardSeed({
    inventory: [{ id: 901, product_id: 1, date: new Date(D), opening_stock: 10, created_by: 1, is_system_row: true }],
  }));
});

/** notifySlack is fire-and-forget; wait until at least n cards arrived. */
const cards = async (n = 1) => {
  for (let i = 0; i < 100 && posted.length < n; i++) await new Promise((r) => setTimeout(r, 20));
  return posted;
};
const textOf = (payload) => JSON.stringify(payload);

test('login failure posts a red security card', async ({ request }) => {
  ctx.mockPrisma.user.findUnique.mockResolvedValue(null);
  const res = await request.post('/api/auth/login', { data: { username: 'ghost', password: 'x' } });
  expect(res.status()).toBe(401);
  const [card] = await cards();
  expect(card.attachments[0].color).toBe('#e01e5a');
  expect(textOf(card)).toContain('ghost');
  expect(textOf(card)).toContain('app.example.test'); // footer links back to the app
});

test('creating a category posts a green card with its name', async ({ request }) => {
  ctx.mockPrisma.category.aggregate.mockResolvedValue({ _max: { display_order: 1 } });
  ctx.mockPrisma.category.create.mockResolvedValue({ id: 5, name: 'Ghee', description: null });
  await request.post('/api/categories', { headers: adminAuth(), data: { name: 'Ghee' } });
  const created = (await cards(1))[0];
  expect(created.attachments[0].color).toBe('#2eb886');
  expect(textOf(created)).toContain('Ghee');
});

test('finalizing the last shift posts per-shift cards and a day summary with exact totals', async ({ request }) => {
  const save = (user, items) => request.post('/api/inventory/daily', { headers: auth(user), data: { date: D, items, finalize: true } });
  await save(10, [{ product_id: 1, stock_received: 20, night_stock: 5 }]);
  await save(11, [{ product_id: 1, stock_received: 8, night_stock: 6 }]);
  await save(12, [{ product_id: 1, stock_received: 4, night_stock: 3 }]);

  const all = await cards(4);
  const titles = all.map((p) => p.text);
  expect(titles[0]).toMatch(/^Shift Finalized — Morning by morning_user — ₹1,250\.00$/);
  expect(titles[1]).toMatch(/^Shift Finalized — Midday by midday_user — ₹350\.00$/);
  expect(titles).toContain('Opening Stock Propagated for 2026-04-04');

  const summary = all.find((p) => p.text.startsWith('Day Complete'));
  const body = textOf(summary);
  expect(body).toContain('Friday, 3 Apr 2026');
  expect(body).toContain('₹1,950.00'); // 39 sold × ₹50
  expect(body).toContain('₹390.00');   // × ₹10 margin
  expect(body).toContain('morning_user');
  expect(body).toContain('evening_user');
});

test('every catalogued event renders a card (no event falls through to the default text)', async () => {
  const { notifySlack, SLACK_EVENTS } = require('../../utils/slack');
  const rich = {
    date: D, shiftName: 'Morning', name: 'Thing', username: 'someone', userId: 10, actorId: 1,
    targetUsername: 'target', targetId: 11, productName: 'Toned Milk', productId: 1, ip: '10.0.0.1',
    sellingPrice: '50.00', purchasePrice: '40.00', effectiveDate: '2026-04-03', shiftId: 1,
    registeredById: 1, oldShiftId: 1, newShiftId: 2, newRole: 'admin', oldRole: 'salesperson',
    newIsActive: true, oldIsActive: false, newUsername: 'b', oldUsername: 'a', isSuperAdmin: true,
    isActive: true, count: 3, attemptedUsername: 'x', unit: 'pkt', type: 'Toned', role: 'salesperson',
    reason: 'because', productsCount: 2, productCount: 3, mobile: '9999999999', keysUpdated: ['k'],
    description: 'desc', dates: ['2026-04-01'], category: 'Milk', message: 'boom', env: 'test',
    signal: 'SIGTERM', path: '/api/x', method: 'GET',
  };
  const events = Object.values(SLACK_EVENTS);
  for (const event of events) await notifySlack(event, rich);

  const all = await cards(events.length);
  const defaults = all.filter((p) => p.text.startsWith('[Daily Counter Sales VMD] Event:'));
  expect(defaults.map((p) => p.text)).toEqual([]);
  expect(all).toHaveLength(events.length);
  all.forEach((p) => {
    expect(p.attachments[0].color).toMatch(/^#[0-9a-f]{6}$/);
    expect(p.attachments[0].blocks.length).toBeGreaterThan(1);
  });
});

test('events resolve names for ids (actor, shift, product, target user)', async () => {
  const { notifySlack, SLACK_EVENTS } = require('../../utils/slack');
  await notifySlack(SLACK_EVENTS.USER_PASSWORD_RESET, { actorId: 1, targetId: 11 });
  await notifySlack(SLACK_EVENTS.SHIFT_UNLOCKED, { date: D, shiftId: 3, userId: 1 });
  await notifySlack(SLACK_EVENTS.RATE_DEACTIVATED, { productId: 2, actorId: 1 });
  await notifySlack(SLACK_EVENTS.USER_DELETED, { targetUsername: 'gone', actorId: 999 }); // unknown actor id

  const [reset, unlocked, rate, deleted] = await cards(4);
  expect(textOf(reset)).toContain('midday_user');
  expect(textOf(unlocked)).toContain('Evening');
  expect(textOf(rate)).toContain('Curd 400g');
  expect(textOf(deleted)).toContain('User #999');
});

test('a failing webhook never breaks the API request', async ({ request }) => {
  hookStatus = 500;
  ctx.mockPrisma.user.findUnique.mockResolvedValue(null);
  const res = await request.post('/api/auth/login', { data: { username: 'ghost', password: 'x' } });
  expect(res.status()).toBe(401);
  await cards(1);
  expect(posted.length).toBe(1); // attempted, error swallowed
});
