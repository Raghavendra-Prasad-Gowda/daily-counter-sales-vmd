'use strict';

/**
 * Behaviour tests for settings, audit-log viewer, shift locks and day locks
 * (including the time-dependent auto-lock, driven with a frozen India clock).
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');
const { ALL_SHIFTS, bearer, recorder } = require('../helpers/fixtures');

const { test, ctx, makeAdminToken, makeSuperAdminToken, makeSalespersonToken } = setupSuite();

let audit;
test.beforeEach(() => {
  audit = recorder();
  ctx.mockPrisma.auditLog.create.mockImplementation(audit);
});
const as = (token) => ({ headers: bearer(token) });
const auditData = (i = 0) => audit.calls[i][0].data;
const prismaErr = (code) => Object.assign(new Error(code), { code });

// ─── Settings: profile ────────────────────────────────────────────────────────

test.describe('GET /api/settings/profile', () => {
  test('returns the caller\'s profile without the password hash', async ({ request }) => {
    const finder = recorder(async () => ({ id: 2, username: 'bob', role: 'salesperson' }));
    ctx.mockPrisma.user.findUnique.mockImplementation(finder);
    const res = await request.get('/api/settings/profile', as(makeSalespersonToken()));
    expect(res.status()).toBe(200);
    expect(finder.calls[0][0].where).toEqual({ id: 2 });
    expect(finder.calls[0][0].select.password_hash).toBeUndefined();
  });

  test('404 when the account no longer exists', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(null);
    expect((await request.get('/api/settings/profile', as(makeAdminToken()))).status()).toBe(404);
  });
});

test.describe('PUT /api/settings/profile', () => {
  let updater;
  test.beforeEach(() => {
    updater = recorder(async ({ data }) => ({ id: 2, username: 'bob', mobile: null, role: 'salesperson', ...data }));
    ctx.mockPrisma.user.update.mockImplementation(updater);
  });
  const put = (request, data, token = makeSalespersonToken()) =>
    request.put('/api/settings/profile', { ...as(token), data });

  test('salespeople may change their mobile but not their username', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ role: 'salesperson', username: 'bob' });
    expect((await put(request, { username: 'robert' })).status()).toBe(403);
    expect(updater.calls).toHaveLength(0);

    expect((await put(request, { username: 'bob', mobile: '12345' })).status()).toBe(200);
    expect(updater.calls[0][0].data).toEqual({ mobile: '12345' });
    expect(auditData()).toMatchObject({ action: 'PROFILE_UPDATED', record_id: 2 });
  });

  test('admins can rename themselves; username collision → 400; user missing → 404', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ role: 'admin', username: 'boss' });
    expect((await put(request, { username: 'chief' }, makeAdminToken())).status()).toBe(200);
    expect(updater.calls[0][0].data).toEqual({ username: 'chief' });

    ctx.mockPrisma.user.update.mockRejectedValue(prismaErr('P2002'));
    const dup = await put(request, { username: 'taken' }, makeAdminToken());
    expect(dup.status()).toBe(400);
    expect((await dup.json()).message).toBe('Username already exists');

    ctx.mockPrisma.user.update.mockRejectedValue(new Error('boom'));
    expect((await put(request, { username: 'x' }, makeAdminToken())).status()).toBe(500);

    ctx.mockPrisma.user.findUnique.mockResolvedValue(null);
    expect((await put(request, { mobile: '1' }, makeAdminToken())).status()).toBe(404);
  });

  test('an empty update is allowed and writes nothing', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ role: 'admin', username: 'boss' });
    expect((await put(request, {}, makeAdminToken())).status()).toBe(200);
    expect(updater.calls[0][0].data).toEqual({});
  });

  test('validation errors are 400', async ({ request }) => {
    expect((await put(request, { username: '' })).status()).toBe(400);
    expect((await put(request, { mobile: '9'.repeat(21) })).status()).toBe(400);
  });
});

// ─── Settings: password ───────────────────────────────────────────────────────

test.describe('POST /api/settings/change-password', () => {
  const post = (request, data) => request.post('/api/settings/change-password', { ...as(makeSalespersonToken()), data });

  test('verifies the current password, stores a new bcrypt hash and audits without secrets', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ id: 2, password_hash: 'OLD' });
    const seen = {};
    ctx.mockBcrypt.compare = async (p, h) => { seen.compare = [p, h]; return true; };
    ctx.mockBcrypt.hash = async (p, r) => { seen.hash = [p, r]; return 'NEW'; };
    const updater = recorder(async () => ({}));
    ctx.mockPrisma.user.update.mockImplementation(updater);

    const res = await post(request, { currentPassword: 'oldpass12', newPassword: 'newpass123' });
    expect(res.status()).toBe(200);
    expect(seen).toEqual({ compare: ['oldpass12', 'OLD'], hash: ['newpass123', 10] });
    expect(updater.calls[0][0]).toEqual({ where: { id: 2 }, data: { password_hash: 'NEW' } });
    expect(auditData()).toMatchObject({ action: 'PASSWORD_CHANGED', record_id: 2 });
    expect(JSON.stringify(auditData())).not.toMatch(/oldpass12|newpass123|OLD|NEW/);
  });

  test('wrong current password → 400 and nothing is changed', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ id: 2, password_hash: 'OLD' });
    ctx.mockBcrypt.compare = async () => false;
    const updater = recorder();
    ctx.mockPrisma.user.update.mockImplementation(updater);
    const res = await post(request, { currentPassword: 'wrong', newPassword: 'newpass123' });
    expect(res.status()).toBe(400);
    expect((await res.json()).message).toMatch(/incorrect/i);
    expect(updater.calls).toHaveLength(0);
  });

  test('404 for a deleted account; 400 for weak new passwords', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(null);
    expect((await post(request, { currentPassword: 'x', newPassword: 'newpass123' })).status()).toBe(404);
    expect((await post(request, { currentPassword: 'x', newPassword: 'short' })).status()).toBe(400);
    expect((await post(request, { newPassword: 'newpass123' })).status()).toBe(400);
  });
});

// ─── Settings: app settings ───────────────────────────────────────────────────

test.describe('App settings', () => {
  test('GET parses JSON values and falls back to the raw string', async ({ request }) => {
    ctx.mockPrisma.appSettings.findMany.mockResolvedValue([
      { setting_key: 'obj', setting_value: '{"a":1}' },
      { setting_key: 'num', setting_value: '42' },
      { setting_key: 'bool', setting_value: 'true' },
      { setting_key: 'text', setting_value: 'hello world' },
    ]);
    const res = await request.get('/api/settings/app', as(makeSalespersonToken()));
    expect(await res.json()).toEqual({ obj: { a: 1 }, num: 42, bool: true, text: 'hello world' });
  });

  test('PUT upserts every key atomically, JSON-encoding objects and stringifying scalars', async ({ request }) => {
    const upserts = recorder(async () => ({}));
    ctx.mockPrisma.appSettings.upsert.mockImplementation(upserts);
    let batch;
    ctx.mockPrisma.$transaction.mockImplementation(async (ops, opts) => { batch = { ops, opts }; return Promise.all(ops); });

    const res = await request.put('/api/settings/app', { ...as(makeAdminToken()), data: { theme: 'dark', limits: { a: 1 }, flag: true, n: 5 } });
    expect(res.status()).toBe(200);
    expect(batch.ops).toHaveLength(4);
    expect(batch.opts).toEqual({ timeout: 30000 });
    const byKey = Object.fromEntries(upserts.calls.map(([a]) => [a.where.setting_key, a]));
    expect(byKey.theme.update.setting_value).toBe('dark');
    expect(byKey.limits.update.setting_value).toBe('{"a":1}');
    expect(byKey.flag.create.setting_value).toBe('true');
    expect(byKey.n.create).toMatchObject({ setting_value: '5', updated_by: 1 });
    expect(JSON.parse(auditData().new_values).keys_updated.sort()).toEqual(['flag', 'limits', 'n', 'theme']);
  });

  test('PUT is admin-only and rejects non-object bodies', async ({ request }) => {
    expect((await request.put('/api/settings/app', { ...as(makeSalespersonToken()), data: { a: 1 } })).status()).toBe(403);
    expect((await request.put('/api/settings/app', { ...as(makeAdminToken()), data: [1, 2] })).status()).toBe(400);
  });
});

// ─── Audit logs ───────────────────────────────────────────────────────────────

test.describe('GET /api/audit-logs — query handling', () => {
  let counter;
  let finder;
  test.beforeEach(() => {
    counter = recorder(async () => 123);
    finder = recorder(async () => []);
    ctx.mockPrisma.auditLog.count.mockImplementation(counter);
    ctx.mockPrisma.auditLog.findMany.mockImplementation(finder);
  });
  const get = (request, qs = '') => request.get(`/api/audit-logs${qs}`, as(makeSuperAdminToken()));

  test('defaults to page 1 / 50 newest-first and reports pagination', async ({ request }) => {
    const body = await (await get(request)).json();
    expect(finder.calls[0][0]).toMatchObject({ skip: 0, take: 50, orderBy: { timestamp: 'desc' } });
    expect(body.pagination).toEqual({ total: 123, page: 1, limit: 50, totalPages: 3 });
  });

  test('computes skip/take from page and limit; clamps to sane bounds', async ({ request }) => {
    await get(request, '?page=3&limit=10');
    expect(finder.calls[0][0]).toMatchObject({ skip: 20, take: 10 });

    await get(request, '?page=0&limit=1000');
    expect(finder.calls[1][0]).toMatchObject({ skip: 0, take: 100 });

    await get(request, '?page=abc&limit=-5');
    expect(finder.calls[2][0]).toMatchObject({ skip: 0, take: 1 });

    await get(request, '?limit=0');
    expect(finder.calls[3][0].take).toBe(50);
  });

  test('applies the same filters to count and findMany', async ({ request }) => {
    await get(request, '?userId=7&action=LOGIN&tableName=users&startDate=2025-01-01&endDate=2025-01-31');
    const where = finder.calls[0][0].where;
    expect(counter.calls[0][0].where).toEqual(where);
    expect(where).toMatchObject({ user_id: 7, action: 'LOGIN', table_name: 'users' });
    expect(where.timestamp.gte.getHours()).toBe(0);
    expect(where.timestamp.lte.getHours()).toBe(23);
    expect(where.timestamp.lte.getMilliseconds()).toBe(999);
  });

  test('supports open-ended date ranges', async ({ request }) => {
    await get(request, '?startDate=2025-01-01');
    await get(request, '?endDate=2025-01-31');
    expect(Object.keys(finder.calls[0][0].where.timestamp)).toEqual(['gte']);
    expect(Object.keys(finder.calls[1][0].where.timestamp)).toEqual(['lte']);
  });

  test('parses stored JSON and keeps unparsable values as raw strings', async ({ request }) => {
    ctx.mockPrisma.auditLog.findMany.mockResolvedValue([
      { id: 1, old_values: '{"a":1}', new_values: 'not json' },
      { id: 2, old_values: null, new_values: null },
    ]);
    const { data } = await (await get(request)).json();
    expect(data[0]).toMatchObject({ old_values: { a: 1 }, new_values: 'not json' });
    expect(data[1]).toMatchObject({ old_values: null, new_values: null });
  });

  test('rejects malformed filters with 400', async ({ request }) => {
    expect((await get(request, '?userId=abc')).status()).toBe(400);
    expect((await get(request, '?startDate=nope')).status()).toBe(400);
    expect((await get(request, '?endDate=nope')).status()).toBe(400);
  });

  test('is restricted to super admins', async ({ request }) => {
    expect((await request.get('/api/audit-logs', as(makeAdminToken()))).status()).toBe(403);
    expect((await request.get('/api/audit-logs', as(makeSalespersonToken()))).status()).toBe(403);
  });
});

test.describe('GET /api/audit-logs/filters', () => {
  test('maps distinct values and drops rows whose user no longer exists', async ({ request }) => {
    const finder = recorder(async ({ select }) => {
      if (select.action) return [{ action: 'LOGIN' }, { action: 'LOGOUT' }];
      if (select.table_name) return [{ table_name: 'users' }];
      return [{ user: { id: 1, username: 'a' } }, { user: null }];
    });
    ctx.mockPrisma.auditLog.findMany.mockImplementation(finder);
    const body = await (await request.get('/api/audit-logs/filters', as(makeSuperAdminToken()))).json();
    expect(body).toEqual({ actions: ['LOGIN', 'LOGOUT'], tableNames: ['users'], users: [{ id: 1, username: 'a' }] });
  });
});

// ─── Shift locks ──────────────────────────────────────────────────────────────

test.describe('Shift lock endpoints', () => {
  test('GET merges shifts with lock rows and exposes who locked', async ({ request }) => {
    ctx.mockPrisma.shift.findMany.mockResolvedValue(ALL_SHIFTS);
    ctx.mockPrisma.shiftLock.findMany.mockResolvedValue([
      { shift_id: 2, is_locked: true, locked_at: new Date('2025-01-01T08:00:00Z'), locker: { id: 9, username: 'boss' } },
      { shift_id: 3, is_locked: false, locked_at: null, locker: null },
    ]);
    const res = await request.get('/api/inventory/lock/shift-lock/2025-01-01', as(makeSalespersonToken()));
    const body = await res.json();
    expect(body.map((s) => [s.shift_name, s.is_locked])).toEqual([['Morning', false], ['Midday', true], ['Evening', false]]);
    expect(body[0]).toMatchObject({ locked_at: null, locked_by: null, is_last_shift: false, display_order: 1 });
    expect(body[1].locked_by).toEqual({ id: 9, username: 'boss' });
    expect(body[1].locked_at).toBe('2025-01-01T08:00:00.000Z');
    expect(body[2]).toMatchObject({ is_last_shift: true, locked_by: null });
  });

  test('POST locks a shift and audits SHIFT_LOCKED', async ({ request }) => {
    const upsert = recorder(async () => ({ id: 5, is_locked: true }));
    ctx.mockPrisma.shiftLock.upsert.mockImplementation(upsert);
    const res = await request.post('/api/inventory/lock/shift-lock/2025-01-01/2', as(makeAdminToken()));
    expect(res.status()).toBe(200);
    const { where, create, update } = upsert.calls[0][0];
    expect(where.date_shift_id.shift_id).toBe(2);
    expect(new Date(where.date_shift_id.date).toISOString().slice(0, 10)).toBe('2025-01-01');
    expect(create).toMatchObject({ shift_id: 2, is_locked: true, locked_by: 1 });
    expect(update).toMatchObject({ is_locked: true, locked_by: 1 });
    expect(auditData()).toMatchObject({ action: 'SHIFT_LOCKED', record_id: 5 });
  });

  test('DELETE unlocks a shift (clears locked_at) and audits SHIFT_UNLOCKED', async ({ request }) => {
    const upsert = recorder(async () => ({ id: 5, is_locked: false }));
    ctx.mockPrisma.shiftLock.upsert.mockImplementation(upsert);
    const res = await request.delete('/api/inventory/lock/shift-lock/2025-01-01/2', as(makeAdminToken()));
    expect(res.status()).toBe(200);
    expect(upsert.calls[0][0].update).toMatchObject({ is_locked: false, locked_at: null, locked_by: 1 });
    expect(upsert.calls[0][0].create).toMatchObject({ is_locked: false });
    expect(auditData()).toMatchObject({ action: 'SHIFT_UNLOCKED' });
  });

  test('invalid date / shift id → 400; salespeople cannot lock or unlock', async ({ request }) => {
    for (const method of ['post', 'delete']) {
      expect((await request[method]('/api/inventory/lock/shift-lock/bad-date/2', as(makeAdminToken()))).status()).toBe(400);
      expect((await request[method]('/api/inventory/lock/shift-lock/2025-01-01/zero', as(makeAdminToken()))).status()).toBe(400);
      expect((await request[method]('/api/inventory/lock/shift-lock/2025-01-01/0', as(makeAdminToken()))).status()).toBe(400);
      expect((await request[method]('/api/inventory/lock/shift-lock/2025-01-01/2', as(makeSalespersonToken()))).status()).toBe(403);
    }
  });
});

// ─── Day lock / unlock ────────────────────────────────────────────────────────

test.describe('Day lock endpoints', () => {
  let tx;
  test.beforeEach(() => {
    tx = {
      inventoryLock: { upsert: recorder(async ({ create }) => ({ id: 4, ...create })) },
      dailyInventory: {
        groupBy: recorder(async () => [{ product_id: 1, _sum: { night_stock: '6' } }]),
        upsert: recorder(async () => ({})),
        updateMany: recorder(async () => ({ count: 2 })),
      },
      shift: { findFirst: recorder(async () => ALL_SHIFTS[2]) },
      user: { findMany: recorder(async () => [{ id: 30 }]) },
      product: { findMany: recorder(async () => [{ id: 1 }, { id: 2 }]) },
      auditLog: { create: audit },
    };
    ctx.mockPrisma.$transaction.mockImplementation(async (cb, opts) => { tx.opts = opts; return cb(tx); });
  });

  test('POST lock: locks, propagates next-day opening stock and audits in ONE transaction', async ({ request }) => {
    const res = await request.post('/api/inventory/lock/2025-01-31', as(makeAdminToken()));
    expect(res.status()).toBe(200);
    expect(tx.opts).toEqual({ timeout: 30000 });

    expect(tx.inventoryLock.upsert.calls[0][0].create).toMatchObject({ is_locked: true, locked_by: 1 });
    expect(tx.dailyInventory.groupBy.calls[0][0].where.created_by).toEqual({ in: [30] });

    const ups = tx.dailyInventory.upsert.calls.map(([a]) => a);
    expect(ups).toHaveLength(2);
    // Month boundary: 31 Jan → 1 Feb
    expect(new Date(ups[0].create.date).toISOString().slice(0, 10)).toBe('2025-02-01');
    expect(ups.find((u) => u.create.product_id === 1).create.opening_stock).toBe(6);
    expect(ups.find((u) => u.create.product_id === 2).create.opening_stock).toBe(0);
    expect(auditData()).toMatchObject({ action: 'DAY_LOCKED', record_id: 4 });
  });

  test('POST lock: a propagation failure rolls back — 500, no audit record', async ({ request }) => {
    tx.dailyInventory.upsert = async () => { throw new Error('write failed'); };
    const res = await request.post('/api/inventory/lock/2025-01-31', as(makeAdminToken()));
    expect(res.status()).toBe(500);
    expect(audit.calls).toHaveLength(0);
  });

  test('DELETE unlock: unlocks and nulls next-day system opening stock atomically', async ({ request }) => {
    tx.inventoryLock.upsert = recorder(async ({ create }) => ({ id: 4, ...create }));
    const res = await request.delete('/api/inventory/lock/2025-01-31', as(makeAdminToken()));
    expect(res.status()).toBe(200);

    expect(tx.inventoryLock.upsert.calls[0][0].update).toMatchObject({ is_locked: false, locked_by: 1, locked_at: null });
    const clear = tx.dailyInventory.updateMany.calls[0][0];
    expect(clear.data).toEqual({ opening_stock: null });
    expect(clear.where.is_system_row).toBe(true);
    expect(new Date(clear.where.date).toISOString().slice(0, 10)).toBe('2025-02-01');
    expect(auditData()).toMatchObject({ action: 'DAY_UNLOCKED' });
  });

  test('lock/unlock are admin-only', async ({ request }) => {
    expect((await request.post('/api/inventory/lock/2025-01-31', as(makeSalespersonToken()))).status()).toBe(403);
    expect((await request.delete('/api/inventory/lock/2025-01-31', as(makeSalespersonToken()))).status()).toBe(403);
  });
});

// ─── GET /api/inventory/lock/:date — auto-lock with a frozen clock ────────────

test.describe('GET /api/inventory/lock/:date — auto-lock', () => {
  const RealDate = Date;
  /** Runs fn with `new Date()` / `Date.now()` frozen to the given instant. */
  const withNow = async (iso, fn) => {
    const fixed = new RealDate(iso).getTime();
    class FrozenDate extends RealDate {
      constructor(...args) { if (args.length === 0) super(fixed); else super(...args); }
      static now() { return fixed; }
    }
    global.Date = FrozenDate;
    try { return await fn(); } finally { global.Date = RealDate; }
  };

  // 2025-03-10 09:00 UTC = 14:30 IST (well past 1 AM)
  const AFTERNOON_IST = '2025-03-10T09:00:00Z';
  // 2025-03-09 19:00 UTC = 00:30 IST on the 10th (before the 1 AM cut-off)
  const JUST_AFTER_MIDNIGHT_IST = '2025-03-09T19:00:00Z';

  let tx;
  let lockUpsert;
  test.beforeEach(() => {
    lockUpsert = recorder(async ({ create }) => ({ id: 7, ...create }));
    tx = {
      inventoryLock: { upsert: lockUpsert },
      dailyInventory: { groupBy: async () => [], upsert: async () => ({}) },
      shift: { findFirst: async () => null },
      user: { findMany: async () => [] },
      product: { findMany: async () => [{ id: 1 }] },
      auditLog: { create: audit },
    };
    ctx.mockPrisma.$transaction.mockImplementation(async (cb) => cb(tx));
  });

  const call = (date, user = { id: 2, role: 'salesperson' }) => {
    const { getLockStatus } = require('../../controllers/inventory-lock.controller');
    const res = { statusCode: 200, body: undefined, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
    return getLockStatus({ params: { date }, user }, res, (e) => { throw e; }).then(() => res);
  };

  test('locks a past, unlocked date once India time is past 1 AM and propagates stock', async () => {
    ctx.mockPrisma.inventoryLock.findUnique.mockResolvedValue(null);
    const res = await withNow(AFTERNOON_IST, () => call('2025-03-09'));

    expect(res.body).toMatchObject({ is_locked: true, locked_by: null, can_edit: false });
    expect(lockUpsert.calls[0][0].create).toMatchObject({ is_locked: true, locked_by: null });
    expect(audit.calls[0][0].data).toMatchObject({ action: 'AUTO_LOCKED', user_id: 1 });
    expect(JSON.parse(audit.calls[0][0].data.new_values)).toEqual({ date: '2025-03-09', locked_by: 'system' });
  });

  test('does not lock today', async () => {
    ctx.mockPrisma.inventoryLock.findUnique.mockResolvedValue(null);
    const res = await withNow(AFTERNOON_IST, () => call('2025-03-10'));
    expect(res.body).toMatchObject({ is_locked: false, can_edit: true });
    expect(lockUpsert.calls).toHaveLength(0);
  });

  test('does not lock yesterday before 1 AM India time', async () => {
    ctx.mockPrisma.inventoryLock.findUnique.mockResolvedValue(null);
    const res = await withNow(JUST_AFTER_MIDNIGHT_IST, () => call('2025-03-09'));
    expect(res.body.is_locked).toBe(false);
    expect(lockUpsert.calls).toHaveLength(0);
  });

  test('uses the India calendar day, not UTC, to decide what is "past"', async () => {
    // 20:00 UTC on the 9th is already 01:30 IST on the 10th → the 9th is now past
    ctx.mockPrisma.inventoryLock.findUnique.mockResolvedValue(null);
    const res = await withNow('2025-03-09T20:00:00Z', () => call('2025-03-09'));
    expect(res.body.is_locked).toBe(true);
  });

  test('respects a manual unlock by an admin', async () => {
    ctx.mockPrisma.inventoryLock.findUnique.mockResolvedValue({ is_locked: false, locked_by: 1, locked_at: null });
    const res = await withNow(AFTERNOON_IST, () => call('2025-03-01'));
    expect(res.body).toMatchObject({ is_locked: false, locked_by: 1, can_edit: true });
    expect(lockUpsert.calls).toHaveLength(0);
  });

  test('re-locks a date that was only system-unlocked (locked_by null)', async () => {
    ctx.mockPrisma.inventoryLock.findUnique.mockResolvedValue({ is_locked: false, locked_by: null });
    const res = await withNow(AFTERNOON_IST, () => call('2025-03-01'));
    expect(res.body.is_locked).toBe(true);
    expect(lockUpsert.calls).toHaveLength(1);
  });

  test('an already-locked date is returned as-is without any writes', async () => {
    const lockedAt = new RealDate('2025-03-02T01:00:00Z');
    ctx.mockPrisma.inventoryLock.findUnique.mockResolvedValue({ is_locked: true, locked_by: 5, locked_at: lockedAt });
    const res = await withNow(AFTERNOON_IST, () => call('2025-03-01'));
    expect(res.body).toMatchObject({ is_locked: true, locked_by: 5, can_edit: false, is_past_deadline: false });
    expect(lockUpsert.calls).toHaveLength(0);
  });
});
