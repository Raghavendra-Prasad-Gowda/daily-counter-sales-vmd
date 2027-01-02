'use strict';

/**
 * What a live server cannot show: day lock + propagation + audit as ONE transaction (and its rollback),
 * unlock clearing next-day opening stock atomically, auto-lock on the India calendar day with a frozen
 * clock, and data that no longer exists (a deleted account, audit rows whose user is gone).
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');
const { ALL_SHIFTS, bearer, recorder } = require('../helpers/fixtures');

const { test, ctx, makeAdminToken, makeSuperAdminToken } = setupSuite();

let audit;
test.beforeEach(() => {
  audit = recorder();
  ctx.mockPrisma.auditLog.create.mockImplementation(audit);
});
const as = (token) => ({ headers: bearer(token) });
const auditData = (i = 0) => audit.calls[i][0].data;

// ─── Settings: profile ────────────────────────────────────────────────────────

test.describe('GET /api/settings/profile', () => {
  test('404 when the account no longer exists', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(null);
    expect((await request.get('/api/settings/profile', as(makeAdminToken()))).status()).toBe(404);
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

test.describe('GET /api/audit-logs: date filters', () => {
  // The page sends India calendar days. On a UTC server the old bounds dropped anything done between
  // 00:00 and 05:30 IST into the previous day; a live run only shows it inside that window.
  test('a YYYY-MM-DD range covers that whole day in India time', async ({ request }) => {
    const finder = recorder(async () => []);
    ctx.mockPrisma.auditLog.findMany.mockImplementation(finder);
    ctx.mockPrisma.auditLog.count.mockResolvedValue(0);
    const res = await request.get('/api/audit-logs?startDate=2025-03-10&endDate=2025-03-11', as(makeSuperAdminToken()));
    expect(res.status()).toBe(200);
    const { timestamp } = finder.calls[0][0].where;
    expect(timestamp.gte.toISOString()).toBe('2025-03-09T18:30:00.000Z'); // 10 Mar 00:00 IST
    expect(timestamp.lte.toISOString()).toBe('2025-03-11T18:29:59.999Z'); // 11 Mar 23:59:59.999 IST
  });

  test('an unreadable date is a 400', async ({ request }) => {
    expect((await request.get('/api/audit-logs?startDate=2025-13-45', as(makeSuperAdminToken()))).status()).toBe(400);
    expect((await request.get('/api/audit-logs?endDate=nope', as(makeSuperAdminToken()))).status()).toBe(400);
  });
});

// ─── Passwords end sessions ───────────────────────────────────────────────────

test.describe('a new password ends the account\'s other sessions', () => {
  const versionOf = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).tv;
  let update;
  test.beforeEach(() => {
    update = recorder(async ({ where }) => ({ id: where.id, role: 'admin', is_super_admin: true, token_version: 4 }));
    ctx.mockPrisma.user.update.mockImplementation(update);
    ctx.mockBcrypt.compare = async () => true;
    ctx.mockBcrypt.hash = async () => 'NEW';
  });

  test('changing your own raises the version and hands this session a new token', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ id: 1, password_hash: 'OLD' });
    const res = await request.post('/api/settings/change-password', {
      ...as(makeAdminToken()), data: { currentPassword: 'old-password', newPassword: 'new-password' },
    });
    expect(res.status()).toBe(200);
    expect(update.calls[0][0].data).toEqual({ password_hash: 'NEW', token_version: { increment: 1 } });
    expect(versionOf((await res.json()).accessToken)).toBe(4);
    expect(res.headers()['set-cookie']).toContain('token=');
  });

  test('resetting someone else\'s raises their version and returns no token', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ role: 'salesperson', is_super_admin: false });
    const res = await request.post('/api/users/77/reset-password', { ...as(makeSuperAdminToken()), data: { password: 'new-password' } });
    expect(res.status()).toBe(200);
    expect(update.calls[0][0].data.token_version).toEqual({ increment: 1 });
    expect((await res.json()).accessToken).toBeUndefined();
  });

  test('resetting your own keeps this session', async ({ request }) => {
    const token = makeSuperAdminToken();
    const own = JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).id;
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ role: 'admin', is_super_admin: true });
    const res = await request.post(`/api/users/${own}/reset-password`, { ...as(token), data: { password: 'new-password' } });
    expect(versionOf((await res.json()).accessToken)).toBe(4);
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
  let shiftUpsert;
  test.beforeEach(() => {
    shiftUpsert = recorder(async () => ({}));
    lockUpsert = recorder(async ({ create }) => ({ id: 7, ...create }));
    tx = {
      inventoryLock: { upsert: lockUpsert },
      dailyInventory: { groupBy: async () => [], upsert: async () => ({}) },
      shift: { findFirst: async () => null },
      user: { findMany: async () => [] },
      product: { findMany: async () => [{ id: 1 }] },
      auditLog: { create: audit },
      shiftLock: { upsert: shiftUpsert },
    };
    ctx.mockPrisma.shift.findMany.mockResolvedValue([{ id: 1 }]);
    ctx.mockPrisma.shiftLock.findMany.mockResolvedValue([]);
    ctx.mockPrisma.$transaction.mockImplementation(async (cb) => cb(tx));
  });

  const call = (date, user = { id: 2, role: 'salesperson' }) => {
    const { getLockStatus } = require('../../controllers/inventory-lock.controller');
    const res = { statusCode: 200, body: undefined, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
    return getLockStatus({ params: { date }, user }, res, (e) => { throw e; }).then(() => res);
  };

  test('does not lock yesterday before 1 AM India time', async () => {
    ctx.mockPrisma.inventoryLock.findUnique.mockResolvedValue(null);
    const res = await withNow(JUST_AFTER_MIDNIGHT_IST, () => call('2025-03-09'));
    expect(res.body.is_locked).toBe(false);
    expect(lockUpsert.calls).toHaveLength(0);
  });

  test('does not lock today, even in the afternoon', async () => {
    ctx.mockPrisma.inventoryLock.findUnique.mockResolvedValue(null);
    const res = await withNow(AFTERNOON_IST, () => call('2025-03-10'));
    expect(res.body).toMatchObject({ is_locked: false, can_edit: true });
    expect(lockUpsert.calls).toHaveLength(0);
  });

  test('respects an unlock made since 1 AM, but not an older one', async () => {
    ctx.mockPrisma.inventoryLock.findUnique.mockResolvedValue({ is_locked: false, locked_by: 1, locked_at: null, updated_at: new RealDate(AFTERNOON_IST) });
    expect((await withNow(AFTERNOON_IST, () => call('2025-03-01'))).body).toMatchObject({ is_locked: false, locked_by: 1, can_edit: true });
    expect(lockUpsert.calls).toHaveLength(0);

    ctx.mockPrisma.inventoryLock.findUnique.mockResolvedValue({ is_locked: false, locked_by: 1, updated_at: new RealDate('2025-03-09T10:00:00Z') });
    expect((await withNow(AFTERNOON_IST, () => call('2025-03-01'))).body.is_locked).toBe(true);
    expect(lockUpsert.calls).toHaveLength(1);
  });

  test('closes an expired shift unlock even when the day is already locked, leaving a fresh one', async () => {
    ctx.mockPrisma.inventoryLock.findUnique.mockResolvedValue({ is_locked: true });
    ctx.mockPrisma.shift.findMany.mockResolvedValue([{ id: 1 }, { id: 2 }, { id: 3 }]);
    ctx.mockPrisma.shiftLock.findMany.mockResolvedValue([
      { shift_id: 1, is_locked: true, credit_locked: false, updated_at: new RealDate('2025-03-09T10:00:00Z') },
      { shift_id: 2, is_locked: false, credit_locked: false, updated_at: new RealDate(AFTERNOON_IST) },
    ]);
    await withNow(AFTERNOON_IST, () => call('2025-03-01'));
    expect(lockUpsert.calls).toHaveLength(0);
    expect(shiftUpsert.calls.map(([a]) => a.where.date_shift_id.shift_id)).toEqual([1]);
  });

  test('uses the India calendar day, not UTC, to decide what is "past"', async () => {
    // 20:00 UTC on the 9th is already 01:30 IST on the 10th → the 9th is now past
    ctx.mockPrisma.inventoryLock.findUnique.mockResolvedValue(null);
    const res = await withNow('2025-03-09T20:00:00Z', () => call('2025-03-09'));
    expect(res.body.is_locked).toBe(true);
  });
});
