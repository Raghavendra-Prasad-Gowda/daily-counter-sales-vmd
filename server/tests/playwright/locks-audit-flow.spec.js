'use strict';

/**
 * Locks & audit trail — behavioural tests.
 *
 * Shift locks (admin override), day-lock status with the auto-lock rule, and
 * the audit log viewer's filtering, pagination and JSON handling.
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');
const { installFakeDb, standardSeed } = require('../helpers/fake-db');

const { test, ctx, makeAdminToken, makeSuperAdminToken, makeToken } = setupSuite();

const adminAuth = () => ({ Authorization: `Bearer ${makeAdminToken()}` });
const superAuth = () => ({ Authorization: `Bearer ${makeSuperAdminToken()}` });
const sales = (id = 10) => ({ Authorization: `Bearer ${makeToken(id, 'salesperson')}` });

const D = '2026-04-03';
const NEXT = '2026-04-04';

let db;

test.beforeEach(() => {
  db = installFakeDb(ctx.mockPrisma, standardSeed());
});

const indiaHour = () => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', hour12: false }).format(new Date())) % 24;
const indiaDate = (offsetDays = 0) => {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
};

// ─── Shift locks ─────────────────────────────────────────────────────────────

test.describe('shift locks', () => {
  test('GET lists every shift with its lock state and who locked it', async ({ request }) => {
    db.shiftLocks.push({ id: 1, date: new Date(D), shift_id: 2, is_locked: true, locked_by: 11, locked_at: new Date('2026-04-03T10:00:00Z') });
    const res = await request.get(`/api/inventory/lock/shift-lock/${D}`, { headers: sales() });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.map((s) => [s.shift_name, s.is_locked])).toEqual([['Morning', false], ['Midday', true], ['Evening', false]]);
    expect(body[1].locked_by).toEqual({ id: 11, username: 'midday_user' });
    expect(body[0].locked_by).toBeNull();
    expect(body[2]).toMatchObject({ is_last_shift: true, display_order: 3 });
  });

  test('admin locks a shift (idempotently) and it is audited', async ({ request }) => {
    expect((await request.post(`/api/inventory/lock/shift-lock/${D}/1`, { headers: adminAuth() })).status()).toBe(200);
    expect((await request.post(`/api/inventory/lock/shift-lock/${D}/1`, { headers: adminAuth() })).status()).toBe(200);
    expect(db.shiftLocks).toHaveLength(1);
    expect(db.shiftLocks[0]).toMatchObject({ shift_id: 1, is_locked: true, credit_locked: true, locked_by: 1 });
    expect(db.auditLogs.filter((a) => a.action === 'SHIFT_LOCKED')).toHaveLength(2);
  });

  test('a locked shift blocks the salesperson; unlocking lets them edit again', async ({ request }) => {
    const item = { product_id: 1, stock_received: 5, night_stock: 0 };
    const post = () => request.post('/api/inventory/daily', { headers: sales(10), data: { date: D, items: [item] } });

    await request.post(`/api/inventory/lock/shift-lock/${D}/1`, { headers: adminAuth() });
    expect((await post()).status()).toBe(403);

    const unlock = await request.delete(`/api/inventory/lock/shift-lock/${D}/1`, { headers: adminAuth() });
    expect(unlock.status()).toBe(200);
    expect(db.shiftLocks[0]).toMatchObject({ is_locked: false, credit_locked: false, locked_at: null });
    expect(db.auditLogs.map((a) => a.action)).toContain('SHIFT_UNLOCKED');
    expect((await post()).status()).toBe(200);
  });

  test('stock and customer credit locks are controlled independently via ?scope=', async ({ request }) => {
    const url = `/api/inventory/lock/shift-lock/${D}/1`;
    const item = { product_id: 1, stock_received: 5, night_stock: 0 };
    const postStock = () => request.post('/api/inventory/daily', { headers: sales(10), data: { date: D, items: [item] } });

    await request.post(url, { headers: adminAuth() });
    expect(db.shiftLocks[0]).toMatchObject({ is_locked: true, credit_locked: true });

    // Unlock only credit → stock stays locked
    expect((await request.delete(`${url}?scope=credit`, { headers: adminAuth() })).status()).toBe(200);
    expect(db.shiftLocks[0]).toMatchObject({ is_locked: true, credit_locked: false });
    expect((await postStock()).status()).toBe(403);

    // Lock credit again, unlock only stock → stock editable, credit stays locked
    await request.post(`${url}?scope=credit`, { headers: adminAuth() });
    expect((await request.delete(`${url}?scope=stock`, { headers: adminAuth() })).status()).toBe(200);
    expect(db.shiftLocks[0]).toMatchObject({ is_locked: false, credit_locked: true, locked_at: null });
    expect((await postStock()).status()).toBe(200);

    const body = await (await request.get(`/api/inventory/lock/shift-lock/${D}`, { headers: sales() })).json();
    expect(body[0]).toMatchObject({ is_locked: false, credit_locked: true });
    expect(db.auditLogs.filter((a) => a.action === 'SHIFT_UNLOCKED').map((a) => JSON.parse(a.new_values).scope)).toEqual(['credit', 'stock']);
  });

  test('credit-only lock on a fresh shift leaves stock open; an invalid scope is a 400', async ({ request }) => {
    const url = `/api/inventory/lock/shift-lock/${D}/2`;
    expect((await request.post(`${url}?scope=credit`, { headers: adminAuth() })).status()).toBe(200);
    expect(db.shiftLocks[0]).toMatchObject({ shift_id: 2, is_locked: false, credit_locked: true });
    expect((await request.post(`${url}?scope=bogus`, { headers: adminAuth() })).status()).toBe(400);
    expect((await request.delete(`${url}?scope=bogus`, { headers: adminAuth() })).status()).toBe(400);
  });

  test('a salesperson finalizing locks both stock and customer credit', async ({ request }) => {
    const res = await request.post('/api/inventory/daily', { headers: sales(10), data: { date: D, finalize: true, items: [{ product_id: 1, stock_received: 5, night_stock: 0 }] } });
    expect(res.status()).toBe(200);
    expect(db.shiftLocks[0]).toMatchObject({ shift_id: 1, is_locked: true, credit_locked: true });
  });

  test('a day lock blocks a salesperson even when their own shift is open; admin is not blocked', async ({ request }) => {
    db.dayLocks.push({ id: 1, date: new Date(D), is_locked: true, locked_by: 1, locked_at: new Date() });
    const data = { date: D, items: [{ product_id: 1, stock_received: 5, night_stock: 0 }] };
    const res = await request.post('/api/inventory/daily', { headers: sales(10), data });
    expect(res.status()).toBe(403);
    expect((await res.json()).message).toMatch(/locked by admin/i);
    expect(db.inventory.filter((r) => r.created_by === 10)).toHaveLength(0);
    expect((await request.post('/api/inventory/daily', { headers: adminAuth(), data })).status()).toBe(200);
  });

  test('a salesperson cannot save or finalize stock for a future date', async ({ request }) => {
    const data = { date: indiaDate(1), finalize: true, items: [{ product_id: 1, stock_received: 5, night_stock: 0 }] };
    const res = await request.post('/api/inventory/daily', { headers: sales(10), data });
    expect(res.status()).toBe(400);
    expect((await res.json()).message).toMatch(/future date/i);
    expect(db.shiftLocks).toHaveLength(0);
    // today is still fine
    expect((await request.post('/api/inventory/daily', { headers: sales(10), data: { ...data, date: indiaDate(0), finalize: false } })).status()).toBe(200);
  });

  test('unlocking a shift that was never locked records an unlocked row', async ({ request }) => {
    const res = await request.delete(`/api/inventory/lock/shift-lock/${D}/3`, { headers: adminAuth() });
    expect(res.status()).toBe(200);
    expect(db.shiftLocks[0]).toMatchObject({ shift_id: 3, is_locked: false });
  });

  test('rejects invalid dates and shift ids with 400', async ({ request }) => {
    expect((await request.get('/api/inventory/lock/shift-lock/garbage', { headers: sales() })).status()).toBe(400);
    expect((await request.post('/api/inventory/lock/shift-lock/garbage/1', { headers: adminAuth() })).status()).toBe(400);
    expect((await request.post(`/api/inventory/lock/shift-lock/${D}/abc`, { headers: adminAuth() })).status()).toBe(400);
    expect((await request.delete(`/api/inventory/lock/shift-lock/${D}/0`, { headers: adminAuth() })).status()).toBe(400);
    expect((await request.delete('/api/inventory/lock/shift-lock/2026-13-45/1', { headers: adminAuth() })).status()).toBe(400);
  });
});

// ─── Day lock status & auto-lock ─────────────────────────────────────────────

test.describe('GET /api/inventory/lock/:date', () => {
  test('an unlocked past day is auto-locked by the system (after 01:00 IST) and propagates stock', async ({ request }) => {
    test.skip(indiaHour() < 1, 'auto-lock only applies after 01:00 India time');
    db.inventory.push({ id: 1, product_id: 1, date: new Date('2020-01-01'), created_by: 12, is_system_row: false, night_stock: 7, stock_5am: 0, stock_12pm: 0, stock_3pm: 0, route_return: 0, total_stock: 7, remaining: 0 });

    const body = await (await request.get('/api/inventory/lock/2020-01-01', { headers: sales() })).json();
    expect(body).toMatchObject({ is_locked: true, locked_by: null, can_edit: false });
    expect(db.auditLogs.map((a) => a.action)).toContain('AUTO_LOCKED');
    const nextDay = db.inventory.find((r) => r.is_system_row && r.product_id === 1 && r.date.getTime() === new Date('2020-01-02').getTime());
    expect(Number(nextDay.opening_stock)).toBe(7);
  });

  test('an admin\'s manual unlock of a past day is respected (no re-auto-lock)', async ({ request }) => {
    test.skip(indiaHour() < 1, 'auto-lock only applies after 01:00 India time');
    db.dayLocks.push({ id: 1, date: new Date('2020-01-01'), is_locked: false, locked_by: 1, locked_at: null });
    const body = await (await request.get('/api/inventory/lock/2020-01-01', { headers: sales() })).json();
    expect(body).toMatchObject({ is_locked: false, can_edit: true });
    expect(db.auditLogs.map((a) => a.action)).not.toContain('AUTO_LOCKED');
  });

  test('today and future days are never auto-locked', async ({ request }) => {
    for (const date of [indiaDate(0), indiaDate(5)]) {
      const body = await (await request.get(`/api/inventory/lock/${date}`, { headers: sales() })).json();
      expect(body).toMatchObject({ is_locked: false, can_edit: true });
    }
    expect(db.dayLocks).toHaveLength(0);
  });

  test('reports an existing manual lock with who and when', async ({ request }) => {
    db.dayLocks.push({ id: 1, date: new Date(D), is_locked: true, locked_by: 1, locked_at: new Date('2026-04-03T20:00:00Z') });
    const body = await (await request.get(`/api/inventory/lock/${D}`, { headers: sales() })).json();
    expect(body).toMatchObject({ is_locked: true, locked_by: 1, can_edit: false });
  });
});

test.describe('POST/DELETE /api/inventory/lock/:date', () => {
  test('locking an empty day still succeeds and creates next-day rows for active products', async ({ request }) => {
    const res = await request.post(`/api/inventory/lock/${D}`, { headers: adminAuth() });
    expect(res.status()).toBe(200);
    const next = db.inventory.filter((r) => r.is_system_row && r.date.getTime() === new Date(NEXT).getTime());
    expect(next.map((r) => r.product_id).sort()).toEqual([1, 2, 3]);
    expect(next.every((r) => Number(r.opening_stock) === 0)).toBe(true);
  });

  test('propagation sums only last-shift users night stock', async ({ request }) => {
    const row = (user, night) => ({ id: 100 + user, product_id: 1, date: new Date(D), created_by: user, is_system_row: false, night_stock: night, stock_5am: 0, stock_12pm: 0, stock_3pm: 0, route_return: 0, total_stock: 0, remaining: 0 });
    db.inventory.push(row(10, 50), row(12, 3));
    await request.post(`/api/inventory/lock/${D}`, { headers: adminAuth() });
    const next = db.inventory.find((r) => r.is_system_row && r.product_id === 1 && r.date.getTime() === new Date(NEXT).getTime());
    expect(Number(next.opening_stock)).toBe(3); // morning user's 50 is a hand-off, not closing stock
  });

  test('unlock on a never-locked day records an unlocked row and audits', async ({ request }) => {
    const res = await request.delete(`/api/inventory/lock/${D}`, { headers: adminAuth() });
    expect(res.status()).toBe(200);
    expect(db.dayLocks[0]).toMatchObject({ is_locked: false, locked_by: 1 });
    expect(db.auditLogs.map((a) => a.action)).toContain('DAY_UNLOCKED');
  });
});

// ─── Audit log viewer ────────────────────────────────────────────────────────

test.describe('GET /api/audit-logs', () => {
  let lastQuery;
  const rows = [
    { id: 3, user_id: 1, action: 'LOGIN', table_name: 'users', record_id: 1, old_values: null, new_values: '{"a":1}', ip_address: '1.1.1.1', outcome: 'SUCCESS', timestamp: new Date('2026-04-03T10:00:00Z'), user: { id: 1, username: 'boss', role: 'admin' } },
    { id: 2, user_id: 1, action: 'USER_UPDATED', table_name: 'users', record_id: 2, old_values: 'not json', new_values: '[1,2]', ip_address: null, outcome: 'SUCCESS', timestamp: new Date('2026-04-02T10:00:00Z'), user: { id: 1, username: 'boss', role: 'admin' } },
  ];

  test.beforeEach(() => {
    lastQuery = null;
    ctx.mockPrisma.auditLog.count.mockImplementation(async () => 120);
    ctx.mockPrisma.auditLog.findMany.mockImplementation(async (args) => {
      if (args.distinct) {
        if (args.distinct[0] === 'action') return [{ action: 'LOGIN' }, { action: 'USER_UPDATED' }];
        if (args.distinct[0] === 'table_name') return [{ table_name: 'users' }];
        return [{ user: { id: 1, username: 'boss' } }, { user: null }];
      }
      lastQuery = args;
      return rows;
    });
  });

  test('returns parsed old/new values (falling back to the raw string) with pagination', async ({ request }) => {
    const res = await request.get('/api/audit-logs?page=2&limit=25', { headers: superAuth() });
    expect(res.status()).toBe(200);
    const body = await res.json();

    expect(body.data[0].new_values).toEqual({ a: 1 });
    expect(body.data[0].old_values).toBeNull();
    expect(body.data[1].old_values).toBe('not json');
    expect(body.data[1].new_values).toEqual([1, 2]);
    expect(body.pagination).toEqual({ total: 120, page: 2, limit: 25, totalPages: 5 });
    expect(lastQuery).toMatchObject({ skip: 25, take: 25, orderBy: { timestamp: 'desc' } });
  });

  test('clamps page and limit to sane bounds', async ({ request }) => {
    await request.get('/api/audit-logs?page=-4&limit=100000', { headers: superAuth() });
    expect(lastQuery).toMatchObject({ skip: 0, take: 100 });
    await request.get('/api/audit-logs?page=abc&limit=0', { headers: superAuth() });
    expect(lastQuery).toMatchObject({ skip: 0, take: 50 });
  });

  test('applies userId, action, tableName and inclusive date filters', async ({ request }) => {
    await request.get('/api/audit-logs?userId=7&action=LOGIN&tableName=users&startDate=2026-04-01&endDate=2026-04-03', { headers: superAuth() });
    expect(lastQuery.where).toMatchObject({ user_id: 7, action: 'LOGIN', table_name: 'users' });
    expect(lastQuery.where.timestamp.gte).toBeInstanceOf(Date);
    expect(lastQuery.where.timestamp.lte).toBeInstanceOf(Date);
  });

  test('rejects a non-numeric userId and invalid dates with 400', async ({ request }) => {
    expect((await request.get('/api/audit-logs?userId=abc', { headers: superAuth() })).status()).toBe(400);
    expect((await request.get('/api/audit-logs?startDate=garbage', { headers: superAuth() })).status()).toBe(400);
    expect((await request.get('/api/audit-logs?endDate=garbage', { headers: superAuth() })).status()).toBe(400);
  });

  test('GET /filters returns distinct actions, tables and users (null users dropped)', async ({ request }) => {
    const body = await (await request.get('/api/audit-logs/filters', { headers: superAuth() })).json();
    expect(body).toEqual({ actions: ['LOGIN', 'USER_UPDATED'], tableNames: ['users'], users: [{ id: 1, username: 'boss' }] });
  });
});

// ─── Shifts & health ─────────────────────────────────────────────────────────

test.describe('GET /api/shifts and /health', () => {
  test('lists shifts in display order', async ({ request }) => {
    const res = await request.get('/api/shifts', { headers: sales() });
    expect(res.status()).toBe(200);
    expect((await res.json()).map((s) => s.name)).toEqual(['Morning', 'Midday', 'Evening']);
  });

  test('health is public and reports healthy when the DB answers, 503 when it does not', async ({ request }) => {
    ctx.mockPrisma.$queryRaw.mockResolvedValue([{ '?column?': 1 }]);
    const ok = await request.get('/health');
    expect(ok.status()).toBe(200);
    expect(await ok.json()).toMatchObject({ status: 'healthy' });

    ctx.mockPrisma.$queryRaw.mockRejectedValue(new Error('db down'));
    const down = await request.get('/health');
    expect(down.status()).toBe(503);
    expect(await down.json()).toEqual({ status: 'unhealthy' });
  });

  test('root responds and unknown routes 404', async ({ request }) => {
    expect((await request.get('/')).status()).toBe(200);
    expect((await request.get('/api/does-not-exist', { headers: sales() })).status()).toBe(404);
  });
});
