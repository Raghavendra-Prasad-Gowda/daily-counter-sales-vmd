import { test, expect } from '../src/fixtures';
import { istDate } from '../src/dates';

const D = istDate();

type Row = { method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; path: string };

// Endpoints each guard must refuse BEFORE touching data, so the bodies are empty and the ids are arbitrary.
const adminOnly: Row[] = [
  { method: 'GET', path: '/api/users' },
  { method: 'POST', path: '/api/auth/register' },
  { method: 'PUT', path: '/api/users/1' },
  { method: 'DELETE', path: '/api/users/1' },
  { method: 'POST', path: '/api/users/1/reset-password' },
  { method: 'POST', path: '/api/products' },
  { method: 'PUT', path: '/api/products/1' },
  { method: 'DELETE', path: '/api/products/1' },
  { method: 'PATCH', path: '/api/products/reorder' },
  { method: 'POST', path: '/api/categories' },
  { method: 'PUT', path: '/api/categories/1' },
  { method: 'DELETE', path: '/api/categories/1' },
  { method: 'PATCH', path: '/api/categories/reorder' },
  { method: 'POST', path: '/api/rates' },
  { method: 'PUT', path: '/api/rates/1' },
  { method: 'DELETE', path: '/api/rates/1' },
  { method: 'GET', path: `/api/inventory/daily/${D}/aggregate` },
  { method: 'GET', path: `/api/inventory/daily/${D}/shifts-summary` },
  { method: 'GET', path: `/api/inventory/range/aggregate?startDate=${D}&endDate=${D}` },
  { method: 'POST', path: `/api/inventory/lock/${D}` },
  { method: 'DELETE', path: `/api/inventory/lock/${D}` },
  { method: 'POST', path: `/api/inventory/lock/shift-lock/${D}/1` },
  { method: 'DELETE', path: `/api/inventory/lock/shift-lock/${D}/1` },
  { method: 'GET', path: `/api/reports/salespersons/${D}/${D}` },
  { method: 'PUT', path: '/api/settings/app' },
  { method: 'GET', path: '/api/customers' },
  { method: 'POST', path: '/api/customers' },
  { method: 'GET', path: '/api/customers/1/ledger' },
  { method: 'POST', path: '/api/customers/1/entries' },
  { method: 'DELETE', path: '/api/customers/1' },
  { method: 'GET', path: '/api/customers/report' },
  { method: 'GET', path: '/api/customers/daily-summary' },
];

const superAdminOnly: Row[] = [
  { method: 'GET', path: '/api/audit-logs' },
  { method: 'GET', path: '/api/audit-logs/filters' },
];

const salespersonOnly: Row[] = [
  { method: 'GET', path: '/api/sales-credit/customers' },
  { method: 'GET', path: '/api/sales-credit/customers/1/ledger' },
  { method: 'GET', path: '/api/sales-credit/daily-summary' },
  { method: 'GET', path: '/api/sales-credit/report' },
  { method: 'POST', path: '/api/sales-credit/customers/1/entries' },
  { method: 'PUT', path: '/api/sales-credit/customers/1/entries/1' },
  { method: 'DELETE', path: '/api/sales-credit/customers/1/entries/1' },
];

// Any signed-in user may read these (purchase prices are hidden from non-admins: see catalog.spec.ts).
const anyUserReads: string[] = [
  '/api/products',
  '/api/categories',
  '/api/rates',
  '/api/shifts',
  '/api/settings/profile',
  '/api/settings/app',
  `/api/inventory/daily/${D}`,
  `/api/inventory/lock/${D}`,
  `/api/inventory/lock/shift-lock/${D}`,
  `/api/reports/daily/${D}`,
];

test.describe('Access control: who is refused', () => {
  for (const row of adminOnly) {
    test(`${row.method} ${row.path.split('?')[0]} needs an admin`, async ({ anon, sales }) => {
      const noToken = await anon.send(row.method, row.path, row.method === 'GET' ? undefined : {});
      expect(noToken.status).toBe(403);
      expect(noToken.body.message).toBe('No token provided!');

      const asSales = await sales.send(row.method, row.path, row.method === 'GET' ? undefined : {});
      expect(asSales.status).toBe(403);
      expect(asSales.body.message).toBe('Require Admin Role!');
    });
  }

  for (const row of superAdminOnly) {
    test(`${row.method} ${row.path} needs a super admin`, async ({ admin, sales, run }) => {
      test.skip(run.adminIsSuper, 'the configured admin is a super admin, so it is allowed through');
      const asSales = await sales.send(row.method, row.path, row.method === 'GET' ? undefined : {});
      expect(asSales.status).toBe(403);
      const asAdmin = await admin.send(row.method, row.path, row.method === 'GET' ? undefined : {});
      expect(asAdmin.status).toBe(403);
      expect(asAdmin.body.message).toBe('Require Super Admin Role!');
    });
  }

  for (const row of salespersonOnly) {
    test(`${row.method} ${row.path} is for salespersons, not admins`, async ({ admin, anon }) => {
      const noToken = await anon.send(row.method, row.path, row.method === 'GET' ? undefined : {});
      expect(noToken.status).toBe(403);
      const asAdmin = await admin.send(row.method, row.path, row.method === 'GET' ? undefined : {});
      expect(asAdmin.status).toBe(403);
      expect(asAdmin.body.message).toBe('Require Salesperson Role!');
    });
  }
});

test.describe('Access control: who is let through', () => {
  for (const path of anyUserReads) {
    test(`GET ${path} works for a salesperson and an admin, not for anonymous`, async ({ anon, sales, admin }) => {
      expect((await anon.get(path)).status).toBe(403);
      expect((await sales.get(path)).status).toBe(200);
      expect((await admin.get(path)).status).toBe(200);
    });
  }

  test('an admin can read the admin lists', async ({ admin }) => {
    for (const path of ['/api/users', '/api/customers', `/api/inventory/daily/${D}/aggregate`]) {
      const res = await admin.get(path);
      expect(res.status, path).toBe(200);
    }
  });

  test('a salesperson can read the salesperson credit screens', async ({ sales }) => {
    for (const path of ['/api/sales-credit/customers', '/api/sales-credit/daily-summary', '/api/sales-credit/report']) {
      const res = await sales.get(path);
      expect(res.status, path).toBe(200);
    }
  });
});
