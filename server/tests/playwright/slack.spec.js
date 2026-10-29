'use strict';

/**
 * Slack notifier tests: every event renders a valid card, IDs are resolved to
 * names, day/shift summaries are computed correctly, and failures never throw.
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');
const { ALL_SHIFTS, SHIFTS, rate, recorder } = require('../helpers/fixtures');

// Scoped to this suite (applied before the app loads, restored after) — utils/slack.js reads env at import time.
const { test, ctx } = setupSuite({}, {
  env: { SLACK_WEBHOOK_URL: 'https://hooks.slack.test/T000/B000/XXXX', APP_URL: 'https://app.example.com' },
});

const slack = () => require('../../utils/slack');
const RealFetch = global.fetch;

let posts;
const installFetch = (impl) => {
  posts = [];
  global.fetch = async (url, init) => {
    posts.push({ url, init, body: JSON.parse(init.body) });
    return impl ? impl(url, init) : { ok: true, status: 200, text: async () => 'ok' };
  };
};
test.beforeEach(() => installFetch());
test.afterEach(() => { global.fetch = RealFetch; });

const cardText = (i = 0) => JSON.stringify(posts[i].body);
const headerOf = (i = 0) => posts[i].body.attachments[0].blocks.find((b) => b.type === 'header').text.text;

// ─── Delivery ─────────────────────────────────────────────────────────────────

test.describe('notifySlack — delivery', () => {
  test('POSTs JSON to the webhook with a coloured attachment and branded footer', async () => {
    await slack().notifySlack('SERVER_STARTED', { env: 'production' });
    expect(posts).toHaveLength(1);
    expect(posts[0].url).toBe(process.env.SLACK_WEBHOOK_URL);
    expect(posts[0].init.method).toBe('POST');
    expect(posts[0].init.headers['Content-Type']).toBe('application/json');
    expect(posts[0].init.signal).toBeTruthy();

    const att = posts[0].body.attachments[0];
    expect(att.color).toBe('#2eb886');
    const footer = att.blocks.at(-1);
    expect(footer.type).toBe('context');
    expect(footer.elements[0].text).toContain('Daily Counter Sales VMD');
    expect(footer.elements[0].text).toContain('<https://app.example.com|Open App>');
    expect(footer.elements[0].text).toMatch(/IST$/);
    expect(att.blocks.at(-2)).toEqual({ type: 'divider' });
    expect(posts[0].body.text).toBe('Server Online — production');
  });

  test('is a silent no-op when SLACK_WEBHOOK_URL is not configured', async () => {
    const saved = process.env.SLACK_WEBHOOK_URL;
    delete process.env.SLACK_WEBHOOK_URL;
    const path = require.resolve('../../utils/slack');
    const cached = require.cache[path];
    delete require.cache[path];
    try {
      const fresh = require('../../utils/slack');
      await fresh.notifySlack('SERVER_STARTED', { env: 'x' });
      expect(posts).toHaveLength(0);
    } finally {
      process.env.SLACK_WEBHOOK_URL = saved;
      delete require.cache[path];
      require.cache[path] = cached;
    }
  });

  test('never throws when the network fails', async () => {
    installFetch(async () => { throw new Error('ECONNRESET'); });
    await expect(slack().notifySlack('SERVER_STARTED', { env: 'x' })).resolves.toBeUndefined();
  });

  test('never throws when Slack answers with an error status', async () => {
    installFetch(async () => ({ ok: false, status: 500, text: async () => 'oops' }));
    await expect(slack().notifySlack('SERVER_STARTED', { env: 'x' })).resolves.toBeUndefined();
  });

  test('never throws when card data is malformed or the DB lookup fails', async () => {
    ctx.mockPrisma.user.findUnique.mockRejectedValue(new Error('db down'));
    await expect(slack().notifySlack('DAY_LOCKED', { date: '2025-01-01', userId: 1 })).resolves.toBeUndefined();
    await expect(slack().notifySlack('DAY_LOCKED', { date: undefined })).resolves.toBeUndefined();
    expect(posts).toHaveLength(0);
  });

  test('unknown events fall back to a plain-text message', async () => {
    await slack().notifySlack('SOMETHING_NEW', {});
    expect(posts[0].body).toEqual({ text: '[Daily Counter Sales VMD] Event: SOMETHING_NEW' });
  });

  test('exports an event catalogue where every key equals its value', () => {
    const { SLACK_EVENTS } = slack();
    for (const [k, v] of Object.entries(SLACK_EVENTS)) expect(v).toBe(k);
    expect(Object.keys(SLACK_EVENTS).length).toBeGreaterThanOrEqual(30);
  });
});

// ─── Every event renders ──────────────────────────────────────────────────────

test.describe('notifySlack — card per event', () => {
  const GREEN = '#2eb886', BLUE = '#1264a3', AMBER = '#e8a838', RED = '#e01e5a', YELLOW = '#f4b400';

  // event → [data, expected colour, expected header fragment]
  const CASES = {
    OPENING_STOCK_PROPAGATED: [{ date: '2025-01-31', productCount: 44 }, GREEN, 'Opening Stock Propagated'],
    SHIFT_FINALIZED: [{ date: '2025-01-01', shiftName: 'Morning', productsCount: 3, shiftSales: 100, openingValue: 50, actorName: 'amy' }, GREEN, 'Shift Finalized'],
    DAY_LOCKED: [{ date: '2025-01-31', actorName: 'boss' }, GREEN, 'Day Locked'],
    DAY_UNLOCKED: [{ date: '2025-01-31', actorName: 'boss' }, AMBER, 'Day Unlocked'],
    AUTO_LOCKED: [{ dates: ['2025-01-01', '2025-01-02'], count: 2 }, YELLOW, 'Auto-Lock'],
    SHIFT_UNLOCKED: [{ date: '2025-01-01', shiftName: 'Midday', actorName: 'boss' }, AMBER, 'Shift Unlocked'],
    SERVER_ERROR: [{ method: 'GET', path: '/api/x', message: 'kaboom', userId: 4 }, RED, 'Server Error'],
    SERVER_STARTED: [{ env: 'production' }, GREEN, 'Server Online'],
    SERVER_SHUTDOWN: [{ env: 'production', signal: 'SIGTERM' }, AMBER, 'Server Shutting Down'],
    DB_HEALTH_FAILED: [{ message: 'timeout' }, RED, 'Database Unreachable'],
    FAILED_LOGIN: [{ attemptedUsername: 'mallory', ip: '9.9.9.9', reason: 'Invalid credentials' }, RED, 'Failed Login'],
    ADMIN_LOGIN: [{ username: 'boss', isSuperAdmin: true, ip: '1.1.1.1' }, GREEN, 'Admin Login'],
    ADMIN_LOGOUT: [{ actorName: 'boss', isSuperAdmin: false }, BLUE, 'Admin Logout'],
    SALESPERSON_LOGIN: [{ username: 'amy', shiftName: 'Morning', ip: '2.2.2.2' }, BLUE, 'Salesperson Login'],
    SALESPERSON_LOGOUT: [{ actorName: 'amy' }, BLUE, 'Salesperson Logout'],
    USER_REGISTERED: [{ username: 'new', role: 'salesperson', shiftName: 'Evening', registeredBy: 'boss' }, GREEN, 'New User Registered'],
    USER_UPDATED: [{ targetUsername: 'amy', actorName: 'boss', oldRole: 'salesperson', newRole: 'admin', newIsActive: false, oldIsActive: true }, AMBER, 'User Updated'],
    USER_DELETED: [{ targetUsername: 'amy', actorName: 'boss' }, RED, 'User Deleted'],
    USER_PASSWORD_RESET: [{ targetUsername: 'amy', actorName: 'boss' }, AMBER, 'Password Reset'],
    MFA_ENABLED: [{ username: 'amy', requiredBy: 'Required by a super admin' }, GREEN, 'MFA Enabled'],
    MFA_DISABLED: [{ username: 'amy' }, RED, 'MFA Disabled'],
    MFA_FAILED: [{ username: 'amy', ip: '1.2.3.4' }, RED, 'Wrong MFA Code'],
    MFA_REQUIRED_SET: [{ username: 'amy', actorName: 'boss' }, AMBER, 'MFA Required'],
    MFA_REQUIRED_UNSET: [{ username: 'amy', actorName: 'boss' }, BLUE, 'MFA No Longer Required'],
    SETTINGS_UPDATED: [{ keysUpdated: ['a', 'b'], actorName: 'boss' }, AMBER, 'App Settings Updated'],
    PROFILE_UPDATED: [{ actorName: 'amy', username: 'amy', mobile: '99' }, BLUE, 'Profile Updated'],
    PASSWORD_CHANGED: [{ actorName: 'amy' }, AMBER, 'Password Changed'],
    PRODUCT_CREATED: [{ name: 'Ghee', unit: 'kg', category: 'Fats', type: 'Cow', actorName: 'boss' }, GREEN, 'Product Added'],
    PRODUCT_UPDATED: [{ name: 'Ghee', isActive: false, actorName: 'boss' }, AMBER, 'Product Updated'],
    PRODUCT_DELETED: [{ name: 'Ghee', actorName: 'boss' }, RED, 'Product Archived'],
    CATEGORY_CREATED: [{ name: 'Fats', description: 'd', actorName: 'boss' }, GREEN, 'Category Added'],
    CATEGORY_UPDATED: [{ name: 'Fats', isActive: true, actorName: 'boss' }, AMBER, 'Category Updated'],
    CATEGORY_DELETED: [{ name: 'Fats', actorName: 'boss' }, RED, 'Category Archived'],
    RATE_CREATED: [{ productName: 'Ghee', sellingPrice: '550', purchasePrice: '500', effectiveDate: '2025-02-01', actorName: 'boss' }, BLUE, 'Rate Set'],
    RATE_UPDATED: [{ productName: 'Ghee', sellingPrice: '560', purchasePrice: '500', effectiveDate: '2025-02-01T00:00:00.000Z', actorName: 'boss' }, AMBER, 'Rate Updated'],
    RATE_DEACTIVATED: [{ productName: 'Ghee', actorName: 'boss' }, RED, 'Rate Removed'],
  };

  for (const [event, [data, color, header]] of Object.entries(CASES)) {
    test(`${event} renders a ${color} card`, async () => {
      // actorName is pre-resolved; prevent enrichment lookups from hitting undefined mocks
      ctx.mockPrisma.user.findUnique.mockResolvedValue({ username: 'resolved' });
      await slack().notifySlack(event, data);
      expect(posts, event).toHaveLength(1);
      expect(posts[0].body.attachments[0].color).toBe(color);
      expect(headerOf()).toContain(header);
      expect(typeof posts[0].body.text).toBe('string');
      expect(posts[0].body.text.length).toBeGreaterThan(0);
      expect(cardText()).not.toMatch(/undefined|\bNaN\b|\[object Object\]/);
    });
  }

  test('the case table covers every event in the catalogue except LAST_SHIFT_FINALIZED (tested separately)', () => {
    const { SLACK_EVENTS } = slack();
    const missing = Object.keys(SLACK_EVENTS).filter((e) => !(e in CASES) && e !== 'LAST_SHIFT_FINALIZED');
    expect(missing).toEqual([]);
  });

  test('card contents: dates are formatted for humans and money in Indian grouping', async () => {
    await slack().notifySlack('SHIFT_FINALIZED', { date: '2025-01-01', shiftName: 'Morning', productsCount: 3, shiftSales: 247181.5, openingValue: 1000, actorName: 'amy' });
    const text = cardText();
    expect(text).toContain('Wednesday, 1 Jan 2025');
    expect(text).toContain('₹2,47,181.50');
    expect(text).toContain('amy');
  });

  test('DAY_LOCKED reports the next day as the propagation target (month boundary)', async () => {
    await slack().notifySlack('DAY_LOCKED', { date: '2025-01-31', actorName: 'boss' });
    expect(cardText()).toContain('Saturday, 1 Feb 2025');
  });

  test('FAILED_LOGIN quotes the attempted username in code formatting', async () => {
    await slack().notifySlack('FAILED_LOGIN', { attemptedUsername: 'mallory', ip: '9.9.9.9', reason: 'x' });
    expect(cardText()).toContain('`mallory`');
  });

  test('SERVER_ERROR only includes the user id when known', async () => {
    await slack().notifySlack('SERVER_ERROR', { method: 'GET', path: '/x', message: 'm' });
    expect(cardText()).not.toContain('User ID');
  });

  test('USER_UPDATED lists only the fields that changed', async () => {
    await slack().notifySlack('USER_UPDATED', {
      targetUsername: 'amy', actorName: 'boss',
      oldRole: 'salesperson', newRole: 'admin',
      oldUsername: 'amy', newUsername: 'amy',
      oldIsActive: true, newIsActive: false,
    });
    const text = cardText();
    expect(text).toContain('Role: *salesperson*');
    expect(text).toContain('Status: *Active*');
    expect(text).not.toContain('Username: *');
  });

  test('footer omits the app link when APP_URL is unset', async () => {
    const saved = process.env.APP_URL;
    delete process.env.APP_URL;
    const path = require.resolve('../../utils/slack');
    const cached = require.cache[path];
    delete require.cache[path];
    try {
      await require('../../utils/slack').notifySlack('SERVER_STARTED', { env: 'x' });
      expect(cardText()).not.toContain('Open App');
    } finally {
      process.env.APP_URL = saved;
      delete require.cache[path];
      require.cache[path] = cached;
    }
  });
});

// ─── Enrichment ───────────────────────────────────────────────────────────────

test.describe('notifySlack — ID resolution', () => {
  test('resolves actorId/userId to a username, falling back to "User #id"', async () => {
    ctx.mockPrisma.user.findUnique.mockImplementation(async ({ where }) => (where.id === 1 ? { username: 'boss' } : null));
    await slack().notifySlack('DAY_UNLOCKED', { date: '2025-01-01', actorId: 1 });
    await slack().notifySlack('DAY_UNLOCKED', { date: '2025-01-01', userId: 77 });
    expect(cardText(0)).toContain('boss');
    expect(cardText(1)).toContain('User #77');
  });

  test('resolves shift, product, target-user and registered-by names', async () => {
    ctx.mockPrisma.user.findUnique.mockImplementation(async ({ where }) => ({ username: `user${where.id}` }));
    ctx.mockPrisma.shift.findUnique = async ({ where }) => (where.id === 2 ? { name: 'Midday' } : null);
    ctx.mockPrisma.product.findUnique.mockImplementation(async ({ where }) => (where.id === 5 ? { name: 'Ghee' } : null));

    await slack().notifySlack('SHIFT_UNLOCKED', { date: '2025-01-01', shiftId: 2, userId: 1 });
    expect(headerOf(0)).toContain('Midday');

    await slack().notifySlack('SHIFT_UNLOCKED', { date: '2025-01-01', shiftId: 9, userId: 1 });
    expect(headerOf(1)).toContain('Shift #9');

    await slack().notifySlack('RATE_DEACTIVATED', { productId: 5, actorId: 1 });
    await slack().notifySlack('RATE_DEACTIVATED', { productId: 6, actorId: 1 });
    expect(cardText(2)).toContain('Ghee');
    expect(cardText(3)).toContain('Product #6');

    await slack().notifySlack('USER_PASSWORD_RESET', { targetId: 8, actorId: 1 });
    expect(cardText(4)).toContain('user8');

    await slack().notifySlack('USER_REGISTERED', { username: 'n', role: 'admin', registeredById: 3 });
    expect(cardText(5)).toContain('user3');
  });

  test('USER_UPDATED resolves old/new shift names for the change summary', async () => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ username: 'boss' });
    ctx.mockPrisma.shift.findUnique = async ({ where }) => ({ name: where.id === 1 ? 'Morning' : 'Evening' });
    await slack().notifySlack('USER_UPDATED', {
      targetUsername: 'amy', actorId: 1, oldShiftId: 1, newShiftId: 3,
      oldRole: 'salesperson', newRole: 'salesperson', oldUsername: 'amy', newUsername: 'amy', oldIsActive: true, newIsActive: true,
    });
    expect(cardText()).toContain('Shift: *Morning* → *Evening*');
  });

  test('SALESPERSON_LOGOUT looks up the user\'s shift name', async () => {
    ctx.mockPrisma.user.findUnique.mockImplementation(async (args) =>
      (args.include ? { username: 'amy', shift: { name: 'Evening' } } : { username: 'amy' }));
    await slack().notifySlack('SALESPERSON_LOGOUT', { userId: 2, ip: '1.2.3.4' });
    expect(cardText()).toContain('Evening');
    expect(cardText()).toContain('1.2.3.4');
  });
});

// ─── Shift finalization numbers ───────────────────────────────────────────────

test.describe('SHIFT_FINALIZED — computed sales and opening value', () => {
  test.beforeEach(() => {
    ctx.mockPrisma.rateSheet.findMany.mockResolvedValue([rate(1, '50', '40'), rate(2, '100', '70')]);
    ctx.mockPrisma.dailyInventory.findMany.mockResolvedValue([
      { product_id: 1, remaining: '10' },
      { product_id: 2, remaining: '2.5' },
      { product_id: 99, remaining: '100' }, // no rate → ignored
    ]);
  });

  test('morning shift: opening value comes from the system rows', async () => {
    ctx.mockPrisma.user.findUnique.mockImplementation(async (args) =>
      (args.include ? { shift: { id: 1, display_order: 1 } } : { username: 'amy' }));
    ctx.mockPrisma.dailyInventory.groupBy.mockResolvedValue([
      { product_id: 1, _max: { opening_stock: '4' } },
      { product_id: 2, _max: { opening_stock: null } },
    ]);
    await slack().notifySlack('SHIFT_FINALIZED', { date: '2025-01-01', userId: 2, shiftName: 'Morning', productsCount: 2 });
    const text = cardText();
    expect(text).toContain('₹750.00'); // 10*50 + 2.5*100
    expect(text).toContain('₹200.00'); // opening 4*50
  });

  test('later shifts: opening value comes from the previous shift\'s night stock', async () => {
    ctx.mockPrisma.user.findUnique.mockImplementation(async (args) =>
      (args.include ? { shift: { id: 2, display_order: 2 } } : { username: 'bob' }));
    ctx.mockPrisma.shift.findFirst.mockResolvedValue(SHIFTS.morning);
    ctx.mockPrisma.user.findMany.mockResolvedValue([{ id: 10 }]);
    ctx.mockPrisma.dailyInventory.groupBy.mockResolvedValue([
      { product_id: 1, _sum: { night_stock: '3' } },
      { product_id: 2, _sum: { night_stock: null } },
    ]);
    await slack().notifySlack('SHIFT_FINALIZED', { date: '2025-01-01', userId: 3, shiftName: 'Midday', productsCount: 2 });
    expect(cardText()).toContain('₹150.00'); // 3*50
  });

  test('missing shift/previous users yield an opening value of zero', async () => {
    ctx.mockPrisma.user.findUnique.mockImplementation(async (args) => (args.include ? { shift: null } : { username: 'x' }));
    await slack().notifySlack('SHIFT_FINALIZED', { date: '2025-01-01', userId: 3, shiftName: 'S', productsCount: 1 });
    expect(cardText()).toContain('₹0.00');
  });
});

// ─── Day summary ──────────────────────────────────────────────────────────────

test.describe('LAST_SHIFT_FINALIZED — day summary', () => {
  const USERS = [
    { id: 10, username: 'morning_amy', shift_id: 1 },
    { id: 20, username: 'midday_bob', shift_id: 2 },
    { id: 30, username: 'evening_cat', shift_id: 3 },
  ];
  const ROWS = {
    10: [{ product_id: 1, created_by: 10, stock_5am: '20', night_stock: '8', remaining: '17' }],
    20: [{ product_id: 1, created_by: 20, stock_12pm: '6', stock_3pm: '4', route_return: '2', night_stock: '3', remaining: '17' }],
    30: [{ product_id: 1, created_by: 30, stock_3pm: '5', night_stock: '2', remaining: '6' }],
  };

  test.beforeEach(() => {
    const p = ctx.mockPrisma;
    p.user.findUnique.mockResolvedValue({ username: 'cat' });
    p.shift.findMany.mockResolvedValue(ALL_SHIFTS);
    p.product.findMany.mockResolvedValue([{ id: 1 }, { id: 2 }]);
    p.rateSheet.findMany.mockResolvedValue([rate(1, '50', '40')]);
    p.dailyInventory.groupBy.mockResolvedValue([{ product_id: 1, _max: { opening_stock: '5' } }]);
    p.user.findMany.mockResolvedValue(USERS);
    p.dailyInventory.findMany.mockImplementation(async ({ where }) => where.created_by.in.flatMap((id) => ROWS[id] || []));
  });

  test('chains openings across shifts and totals sales/profit exactly like the admin summary', async () => {
    await slack().notifySlack('LAST_SHIFT_FINALIZED', { date: '2025-01-01', shiftName: 'Evening', userId: 30 });
    const text = cardText();
    expect(headerOf()).toContain('Day Complete');
    expect(text).toContain('₹2,000.00'); // 40 sold × ₹50
    expect(text).toContain('₹400.00');   // profit
    // Per-user lines use the saved `remaining`, sorted by sales descending
    expect(text.indexOf('morning_amy')).toBeLessThan(text.indexOf('evening_cat'));
    expect(text).toContain('*midday_bob* — ₹850.00 sales');
    expect(text).toContain('*evening_cat* — ₹300.00 sales — ₹60.00 profit');
    expect(text).toContain('Evening finalized by cat');
  });

  test('shifts without users are skipped and an empty day still renders', async () => {
    ctx.mockPrisma.user.findMany.mockResolvedValue([]);
    await slack().notifySlack('LAST_SHIFT_FINALIZED', { date: '2025-01-01', shiftName: 'Evening', userId: 30 });
    expect(cardText()).toContain('₹0.00');
    expect(cardText()).not.toContain('Salesperson Breakdown');
  });

  test('a product with no rows carries the previous opening forward', async () => {
    // Only the midday user has data → morning night stock must NOT be zeroed for midday's opening
    ctx.mockPrisma.user.findMany.mockResolvedValue([USERS[0], USERS[1]]);
    ctx.mockPrisma.dailyInventory.findMany.mockImplementation(async ({ where }) =>
      where.created_by.in.includes(20) ? ROWS[20] : []);
    await slack().notifySlack('LAST_SHIFT_FINALIZED', { date: '2025-01-01', shiftName: 'Midday', userId: 20 });
    // Morning: no rows → opening 5 carried, sold 5 (no night recorded); Midday: 5+6+4+2-3 = 14. Total 19 × 50 = 950
    expect(cardText()).toContain('₹950.00');
  });
});
