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









});

// ─── Day lock status & auto-lock ─────────────────────────────────────────────

test.describe('GET /api/inventory/lock/:date', () => {



});

test.describe('POST/DELETE /api/inventory/lock/:date', () => {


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





});

// ─── Shifts & health ─────────────────────────────────────────────────────────

test.describe('GET /api/shifts and /health', () => {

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

});
