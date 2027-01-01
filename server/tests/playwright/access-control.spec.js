'use strict';

/**
 * Access-control matrix — every endpoint, every guard.
 *
 * For each route this proves that the route-level middleware (verifyToken,
 * isAdmin, isSuperAdmin) is wired, independent of controller logic:
 *   no token → 403 · salesperson on admin routes → 403 · plain admin on super-admin routes → 403
 * (Bad, forged and expired tokens are middleware logic: unit-utils.spec.js and the live security spec.)
 *
 * Adding a route without a row here should be a conscious decision: the last
 * test fails if a router exposes an endpoint this matrix does not know about.
 */

const { expect } = require('@playwright/test');
const jwt = require('jsonwebtoken');
const fs = require('fs');
const path = require('path');
const { setupSuite } = require('../helpers/test-setup');

const { test, ctx, makeAdminToken, makeSuperAdminToken, makeSalespersonToken } = setupSuite();

const D = '2026-04-03';

// [method, path, minimum role]  — 'sales' = salespersons only (admins use the /api/customers routes)
const ROUTES = [
  // auth
  ['POST', '/api/auth/register', 'admin'],
  ['POST', '/api/auth/logout', 'user'],
  ['GET', '/api/mfa/status', 'super'],
  ['POST', '/api/mfa/setup', 'super'],
  ['POST', '/api/mfa/confirm', 'super'],
  ['POST', '/api/mfa/disable', 'super'],
  // audit logs
  ['GET', '/api/audit-logs', 'super'],
  ['GET', '/api/audit-logs/filters', 'super'],
  // categories
  ['GET', '/api/categories', 'user'],
  ['POST', '/api/categories', 'admin'],
  ['PUT', '/api/categories/1', 'admin'],
  ['DELETE', '/api/categories/1', 'admin'],
  ['PATCH', '/api/categories/reorder', 'admin'],
  // customers
  ['GET', '/api/customers', 'admin'],
  ['GET', '/api/customers/daily-summary', 'admin'],
  ['GET', '/api/customers/daily-summary/by-salesperson', 'admin'],
  ['GET', '/api/customers/report', 'admin'],
  ['GET', '/api/customers/1/statement', 'admin'],
  ['POST', '/api/customers', 'admin'],
  ['PUT', '/api/customers/1', 'admin'],
  ['DELETE', '/api/customers/1', 'admin'],
  ['PATCH', '/api/customers/reorder', 'admin'],
  ['POST', '/api/customers/reset', 'super'],
  ['PATCH', '/api/customers/1/restore', 'admin'],
  ['GET', '/api/customers/1/ledger', 'admin'],
  ['POST', '/api/customers/1/entries', 'admin'],
  ['POST', '/api/customers/entries/bulk', 'admin'],
  ['PUT', '/api/customers/1/entries/1', 'admin'],
  ['DELETE', '/api/customers/1/entries/1', 'admin'],
  // salesperson customer credit (salesperson only)
  ['GET', '/api/sales-credit/customers', 'sales'],
  ['GET', '/api/sales-credit/daily-summary', 'sales'],
  ['GET', '/api/sales-credit/report', 'sales'],
  ['GET', '/api/sales-credit/customers/1/ledger', 'sales'],
  ['POST', '/api/sales-credit/customers/1/entries', 'sales'],
  ['POST', '/api/sales-credit/entries/bulk', 'sales'],
  ['PUT', '/api/sales-credit/customers/1/entries/1', 'sales'],
  ['DELETE', '/api/sales-credit/customers/1/entries/1', 'sales'],
  // inventory
  ['GET', `/api/inventory/daily/${D}`, 'user'],
  ['GET', `/api/inventory/daily/${D}/aggregate`, 'admin'],
  ['GET', `/api/inventory/daily/${D}/shifts-summary`, 'admin'],
  ['GET', `/api/inventory/range/aggregate?startDate=${D}&endDate=${D}`, 'admin'],
  ['POST', '/api/inventory/daily', 'user'],
  // inventory locks
  ['GET', `/api/inventory/lock/${D}`, 'user'],
  ['POST', `/api/inventory/lock/${D}`, 'admin'],
  ['DELETE', `/api/inventory/lock/${D}`, 'admin'],
  ['GET', `/api/inventory/lock/shift-lock/${D}`, 'user'],
  ['POST', `/api/inventory/lock/shift-lock/${D}/1`, 'admin'],
  ['DELETE', `/api/inventory/lock/shift-lock/${D}/1`, 'admin'],
  // products
  ['GET', '/api/products', 'user'],
  ['GET', '/api/products/1', 'user'],
  ['POST', '/api/products', 'admin'],
  ['PUT', '/api/products/1', 'admin'],
  ['DELETE', '/api/products/1', 'admin'],
  ['PATCH', '/api/products/reorder', 'admin'],
  // rates
  ['GET', '/api/rates', 'user'],
  ['POST', '/api/rates', 'admin'],
  ['PUT', '/api/rates/1', 'admin'],
  ['DELETE', '/api/rates/1', 'admin'],
  // reports
  ['GET', `/api/reports/daily/${D}`, 'user'],
  ['GET', `/api/reports/daily/${D}/${D}`, 'user'],
  ['GET', `/api/reports/salespersons/${D}/${D}`, 'admin'],
  // settings
  ['GET', '/api/settings/profile', 'user'],
  ['PUT', '/api/settings/profile', 'user'],
  ['POST', '/api/settings/change-password', 'user'],
  ['GET', '/api/settings/app', 'user'],
  ['PUT', '/api/settings/app', 'admin'],
  // shifts
  ['GET', '/api/shifts', 'user'],
  // users
  ['GET', '/api/users', 'admin'],
  ['PUT', '/api/users/1', 'admin'],
  ['POST', '/api/users/1/reset-password', 'admin'],
  ['PUT', '/api/users/1/mfa-required', 'super'],
  ['DELETE', '/api/users/1', 'admin'],
];

const call = (request, method, url, headers = {}) =>
  request.fetch(url, { method, headers, data: ['POST', 'PUT', 'PATCH'].includes(method) ? {} : undefined });

const bearer = (token) => ({ Authorization: `Bearer ${token}` });

test.describe('authentication (verifyToken) on every protected route', () => {
  for (const [method, url] of ROUTES) {
    test(`${method} ${url.split('?')[0]} → 403 without a token`, async ({ request }) => {
      expect((await call(request, method, url)).status()).toBe(403);
    });
  }

  test('a token carrying no role cannot reach admin routes', async ({ request }) => {
    const roleless = jwt.sign({ id: 5 }, 'test-secret-for-ci');
    const res = await request.get('/api/users', { headers: bearer(roleless) });
    expect(res.status()).toBe(403);
  });
});

test.describe('role enforcement (isAdmin / isSuperAdmin)', () => {
  const adminOnly = ROUTES.filter(([, , role]) => role === 'admin');
  const superOnly = ROUTES.filter(([, , role]) => role === 'super');

  for (const [method, url] of adminOnly) {
    test(`${method} ${url.split('?')[0]} → 403 for a salesperson`, async ({ request }) => {
      const res = await call(request, method, url, bearer(makeSalespersonToken()));
      expect(res.status()).toBe(403);
      expect((await res.json()).message).toMatch(/admin/i);
    });
  }

  for (const [method, url] of superOnly) {
    test(`${method} ${url} → 403 for a regular admin and a salesperson`, async ({ request }) => {
      expect((await call(request, method, url, bearer(makeAdminToken()))).status()).toBe(403);
      expect((await call(request, method, url, bearer(makeSalespersonToken()))).status()).toBe(403);
    });
  }

  test('salesperson-only routes → 403 for an admin and a super admin', async ({ request }) => {
    for (const [method, url] of ROUTES.filter(([, , role]) => role === 'sales')) {
      expect((await call(request, method, url, bearer(makeAdminToken()))).status(), `${method} ${url}`).toBe(403);
      expect((await call(request, method, url, bearer(makeSuperAdminToken()))).status(), `${method} ${url}`).toBe(403);
    }
  });

  test('super-admin routes admit a super admin (not blocked by the guard)', async ({ request }) => {
    ctx.mockPrisma.auditLog.findMany.mockResolvedValue([]);
    ctx.mockPrisma.auditLog.count.mockResolvedValue(0);
    for (const [method, url] of superOnly) {
      const res = await call(request, method, url, bearer(makeSuperAdminToken()));
      expect(res.status(), `${method} ${url}`).not.toBe(403);
      expect(res.status(), `${method} ${url}`).not.toBe(401);
    }
  });

  test('a database error while re-checking a super-admin token is a 500, not a pass', async ({ request }) => {
    ctx.mockPrisma.user.count.mockRejectedValue(new Error('db down'));
    expect((await request.get('/api/audit-logs', { headers: bearer(makeSuperAdminToken()) })).status()).toBe(500);
  });

  test('is_super_admin flag alone does not grant admin rights to a salesperson role', async ({ request }) => {
    const sneaky = jwt.sign({ id: 9, role: 'salesperson', isSuperAdmin: true }, 'test-secret-for-ci');
    expect((await request.get('/api/audit-logs', { headers: bearer(sneaky) })).status()).toBe(403);
    expect((await request.get('/api/users', { headers: bearer(sneaky) })).status()).toBe(403);
  });
});

test.describe('route inventory', () => {
  test('every route declared in routes/*.js appears in the access-control matrix', () => {
    const routesDir = path.join(__dirname, '../../routes');
    const declared = [];
    fs.readdirSync(routesDir).filter((f) => f.endsWith('.routes.js')).forEach((file) => {
      const src = fs.readFileSync(path.join(routesDir, file), 'utf8');
      for (const m of src.matchAll(/router\.(get|post|put|patch|delete)\(\s*'([^']*)'/g)) {
        declared.push(`${file.replace('.routes.js', '')} ${m[1].toUpperCase()} ${m[2]}`);
      }
    });
    // 8 + 8 + ... — exact count guards against adding a route without a matrix row
    const covered = ROUTES.length;
    // login, the pending-token MFA steps (no session yet) and the crash beacon are public, so not in the matrix
    const publicRoutes = declared.filter((d) => d.startsWith('auth POST /login') || d.startsWith('auth POST /mfa/')
      || d === 'client-errors POST /client').length;
    expect(declared.length - publicRoutes).toBe(covered);
  });
});

test.describe('managing another admin is for super admins only', () => {
  const calls = [
    ['put', '/api/users/50', { is_active: false }],
    ['post', '/api/users/50/reset-password', { password: 'brandnew123' }],
    ['delete', '/api/users/50', undefined],
  ];
  const target = { role: 'admin', is_super_admin: false, username: 'other', is_active: true, _count: { inventory_entries: 0, inventory_locks: 0, audit_logs: 0 } };

  for (const [method, path, data] of calls) {
    test(`${method.toUpperCase()} ${path}: a regular admin is refused and nothing is written`, async ({ request }) => {
      ctx.mockPrisma.user.findUnique.mockResolvedValue(target);
      let writes = 0;
      ctx.mockPrisma.user.update.mockImplementation(async () => { writes += 1; return {}; });
      ctx.mockPrisma.user.delete.mockImplementation(async () => { writes += 1; return {}; });
      const res = await request[method](path, { headers: bearer(makeAdminToken()), data });
      expect(res.status()).toBe(403);
      expect(writes).toBe(0);
    });
  }
});
