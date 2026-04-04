'use strict';

/**
 * Audit Logs API Tests
 * Suite: Audit Log Routes (/api/audit-logs)
 *
 * Covers: GET /api/audit-logs, GET /api/audit-logs/filters
 *
 * Access rules:
 *   - Both endpoints require isSuperAdmin (admin + is_super_admin = true)
 *   - Regular admins are denied (403)
 *   - Salespersons are denied (403)
 *   - No token → 403
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');

const { test, ctx, makeAdminToken, makeSuperAdminToken, makeSalespersonToken } = setupSuite();

// Default mock data shared across tests
const mockLog = {
  id: 1,
  user_id: 1,
  action: 'LOGIN',
  table_name: 'users',
  record_id: 1,
  old_values: null,
  new_values: null,
  ip_address: '127.0.0.1',
  outcome: 'SUCCESS',
  timestamp: new Date('2026-04-01T10:00:00Z'),
  user: { id: 1, username: 'admin', role: 'admin' },
};

test.beforeEach(() => {
  ctx.mockPrisma.auditLog.findMany.mockResolvedValue([mockLog]);
  ctx.mockPrisma.auditLog.count.mockResolvedValue(1);
});

// ─── GET /api/audit-logs ──────────────────────────────────────────────────────

test.describe('GET /api/audit-logs', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.get('/api/audit-logs');
    expect(res.status()).toBe(403);
  });

  test('returns 403 when salesperson tries to access audit logs', async ({ request }) => {
    const res = await request.get('/api/audit-logs', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });
    expect(res.status()).toBe(403);
  });

  test('returns 403 when regular admin (non-super) tries to access audit logs', async ({ request }) => {
    const res = await request.get('/api/audit-logs', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });
    expect(res.status()).toBe(403);
  });

  test('returns 200 with paginated logs for super admin', async ({ request }) => {
    const res = await request.get('/api/audit-logs', {
      headers: { Authorization: `Bearer ${makeSuperAdminToken()}` },
    });

    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body).toHaveProperty('data');
    expect(body).toHaveProperty('pagination');
    expect(Array.isArray(body.data)).toBe(true);
  });

  test('response includes pagination metadata', async ({ request }) => {
    ctx.mockPrisma.auditLog.count.mockResolvedValue(150);
    ctx.mockPrisma.auditLog.findMany.mockResolvedValue([mockLog]);

    const res = await request.get('/api/audit-logs?page=2&limit=50', {
      headers: { Authorization: `Bearer ${makeSuperAdminToken()}` },
    });

    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.pagination).toMatchObject({
      total: 150,
      page: 2,
      limit: 50,
      totalPages: 3,
    });
  });

  test('returns 200 when filtering by userId', async ({ request }) => {
    const res = await request.get('/api/audit-logs?userId=1', {
      headers: { Authorization: `Bearer ${makeSuperAdminToken()}` },
    });
    expect(res.status()).toBe(200);
  });

  test('returns 400 when userId filter is not a number', async ({ request }) => {
    const res = await request.get('/api/audit-logs?userId=notanumber', {
      headers: { Authorization: `Bearer ${makeSuperAdminToken()}` },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toMatch(/invalid userid/i);
  });

  test('returns 200 when filtering by action', async ({ request }) => {
    const res = await request.get('/api/audit-logs?action=LOGIN', {
      headers: { Authorization: `Bearer ${makeSuperAdminToken()}` },
    });
    expect(res.status()).toBe(200);
  });

  test('returns 200 when filtering by tableName', async ({ request }) => {
    const res = await request.get('/api/audit-logs?tableName=users', {
      headers: { Authorization: `Bearer ${makeSuperAdminToken()}` },
    });
    expect(res.status()).toBe(200);
  });

  test('returns 200 when filtering by date range', async ({ request }) => {
    const res = await request.get(
      '/api/audit-logs?startDate=2026-04-01&endDate=2026-04-04',
      { headers: { Authorization: `Bearer ${makeSuperAdminToken()}` } }
    );
    expect(res.status()).toBe(200);
  });

  test('returns 400 for an invalid startDate', async ({ request }) => {
    const res = await request.get('/api/audit-logs?startDate=not-a-date', {
      headers: { Authorization: `Bearer ${makeSuperAdminToken()}` },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toMatch(/invalid startdate/i);
  });

  test('returns 400 for an invalid endDate', async ({ request }) => {
    const res = await request.get('/api/audit-logs?endDate=not-a-date', {
      headers: { Authorization: `Bearer ${makeSuperAdminToken()}` },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toMatch(/invalid enddate/i);
  });

  test('log entries include user info and outcome field', async ({ request }) => {
    const res = await request.get('/api/audit-logs', {
      headers: { Authorization: `Bearer ${makeSuperAdminToken()}` },
    });

    expect(res.status()).toBe(200);
    const body = await res.json();
    const log = body.data[0];
    expect(log).toHaveProperty('action', 'LOGIN');
    expect(log).toHaveProperty('outcome', 'SUCCESS');
    expect(log).toHaveProperty('user');
    expect(log.user).toHaveProperty('username', 'admin');
  });

  test('clamps limit to 100 maximum', async ({ request }) => {
    const res = await request.get('/api/audit-logs?limit=9999', {
      headers: { Authorization: `Bearer ${makeSuperAdminToken()}` },
    });

    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.pagination.limit).toBe(100);
  });
});

// ─── GET /api/audit-logs/filters ─────────────────────────────────────────────

test.describe('GET /api/audit-logs/filters', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.get('/api/audit-logs/filters');
    expect(res.status()).toBe(403);
  });

  test('returns 403 when salesperson tries to access filters', async ({ request }) => {
    const res = await request.get('/api/audit-logs/filters', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });
    expect(res.status()).toBe(403);
  });

  test('returns 403 when regular admin tries to access filters', async ({ request }) => {
    const res = await request.get('/api/audit-logs/filters', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });
    expect(res.status()).toBe(403);
  });

  test('returns 200 with filter options for super admin', async ({ request }) => {
    let callCount = 0;
    ctx.mockPrisma.auditLog.findMany.mockImplementation(async () => {
      callCount++;
      if (callCount === 1) return [{ action: 'LOGIN' }, { action: 'LOGOUT' }];
      if (callCount === 2) return [{ table_name: 'users' }];
      return [{ user: { id: 1, username: 'admin' } }];
    });

    const res = await request.get('/api/audit-logs/filters', {
      headers: { Authorization: `Bearer ${makeSuperAdminToken()}` },
    });

    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body).toHaveProperty('actions');
    expect(body).toHaveProperty('tableNames');
    expect(body).toHaveProperty('users');
    expect(Array.isArray(body.actions)).toBe(true);
    expect(Array.isArray(body.tableNames)).toBe(true);
    expect(Array.isArray(body.users)).toBe(true);
  });

  test('returns action and tableName arrays populated correctly', async ({ request }) => {
    let callCount = 0;
    ctx.mockPrisma.auditLog.findMany.mockImplementation(async () => {
      callCount++;
      if (callCount === 1) return [{ action: 'LOGIN' }, { action: 'FAILED_LOGIN' }];
      if (callCount === 2) return [{ table_name: 'users' }, { table_name: 'products' }];
      return [];
    });

    const res = await request.get('/api/audit-logs/filters', {
      headers: { Authorization: `Bearer ${makeSuperAdminToken()}` },
    });

    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.actions).toContain('LOGIN');
    expect(body.actions).toContain('FAILED_LOGIN');
    expect(body.tableNames).toContain('users');
    expect(body.tableNames).toContain('products');
  });
});
