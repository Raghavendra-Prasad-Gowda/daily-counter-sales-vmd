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
const { test, ctx, makeToken } = setupSuite({}, {
  env: { SLACK_CARDS_ENABLED: 'true', SLACK_WEBHOOK_URL: HOOK, APP_URL: 'https://app.example.test' },
});

const D = '2026-04-03';
const originalFetch = global.fetch;
let posted;
let hookStatus;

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
    // D is in the past: an admin has just unlocked it, so salespersons can still finalize.
    dayLocks: [{ id: 900, date: new Date(D), is_locked: false, locked_by: 1, updated_at: new Date() }],
    inventory: [{ id: 901, product_id: 1, date: new Date(D), opening_stock: 10, created_by: 1, is_system_row: true }],
  }));
});

/** notifySlack is fire-and-forget; wait until at least n cards arrived. */
const cards = async (n = 1) => {
  for (let i = 0; i < 100 && posted.length < n; i++) await new Promise((r) => setTimeout(r, 20));
  return posted;
};
const textOf = (payload) => JSON.stringify(payload);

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

test('a failing webhook never breaks the API request', async ({ request }) => {
  hookStatus = 500;
  ctx.mockPrisma.user.findUnique.mockResolvedValue(null);
  const res = await request.post('/api/auth/login', { data: { username: 'ghost', password: 'x' } });
  expect(res.status()).toBe(401);
  await cards(1);
  expect(posted.length).toBe(1); // attempted, error swallowed
});
