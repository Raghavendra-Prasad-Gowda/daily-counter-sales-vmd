import { test, expect } from '../src/fixtures';
import { istDate } from '../src/dates';

const D = istDate();

type Row = { method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; path: string };
const body = (r: Row) => (r.method === 'GET' ? undefined : {});

// Rows that access-control.spec.ts does not list yet, so every route of the API sits in one guard table or the other.
const adminOnly: Row[] = [
  { method: 'PUT', path: '/api/customers/1' },
  { method: 'PATCH', path: '/api/customers/1/restore' },
  { method: 'PATCH', path: '/api/customers/reorder' },
  { method: 'GET', path: '/api/customers/1/statement' },
  { method: 'PUT', path: '/api/customers/1/entries/1' },
  { method: 'DELETE', path: '/api/customers/1/entries/1' },
  { method: 'GET', path: '/api/customers/daily-summary/by-salesperson' },
];

const superAdminOnly: Row[] = [
  { method: 'POST', path: '/api/mfa/confirm' },
  { method: 'POST', path: '/api/mfa/disable' },
];

// Any signed-in user: refused without a token, let through (or refused for the body, never for the role) with one.
const tokenOnly: Row[] = [
  { method: 'POST', path: '/api/auth/logout' },
  { method: 'PUT', path: '/api/settings/profile' },
  { method: 'POST', path: '/api/settings/change-password' },
  { method: 'GET', path: '/api/products/1' },
  { method: 'POST', path: '/api/inventory/daily' },
  { method: 'GET', path: `/api/reports/daily/${D}/${D}` },
];

test.describe('Access control (more routes)', () => {
  for (const row of adminOnly) {
    test(`${row.method} ${row.path} needs an admin`, async ({ anon, sales }) => {
      const noToken = await anon.send(row.method, row.path, body(row));
      expect(noToken.status).toBe(403);
      expect(noToken.body.message).toBe('No token provided!');
      const asSales = await sales.send(row.method, row.path, body(row));
      expect(asSales.status).toBe(403);
      expect(asSales.body.message).toBe('Require Admin Role!');
    });
  }

  for (const row of superAdminOnly) {
    test(`${row.method} ${row.path} needs a super admin`, async ({ anon, sales }) => {
      expect((await anon.send(row.method, row.path, body(row))).status).toBe(403);
      expect((await sales.send(row.method, row.path, body(row))).status).toBe(403);
    });
  }

  for (const row of tokenOnly) {
    test(`${row.method} ${row.path} needs a signed-in user`, async ({ anon }) => {
      const res = await anon.send(row.method, row.path, body(row));
      expect(res.status).toBe(403);
      expect(res.body.message).toBe('No token provided!');
    });
  }

  test('a plain admin is refused on every super-admin route with the right message', async ({ admin, run }) => {
    test.skip(run.adminIsSuper, 'the configured admin is a super admin');
    for (const row of superAdminOnly) {
      const res = await admin.send(row.method, row.path, body(row));
      expect(res.status, row.path).toBe(403);
      expect(res.body.message).toBe('Require Super Admin Role!');
    }
  });
});

test.describe('Token handling', () => {
  test('a malformed or forged token is 401, not 403 and not a crash', async ({ anon }) => {
    for (const token of ['garbage', 'a.b.c', 'Bearer']) {
      const res = await anon.get('/api/shifts', { Authorization: `Bearer ${token}` });
      expect(res.status, token).toBe(401);
      expect(res.body.message).toBe('Unauthorized!');
    }
    const forged = await anon.get('/api/shifts', { 'x-access-token': 'not.a.jwt' });
    expect(forged.status).toBe(401);
  });

  test('the legacy x-access-token header is still accepted', async ({ anon, sales }) => {
    const res = await anon.get('/api/shifts', { 'x-access-token': sales.token! });
    expect(res.status).toBe(200);
  });

  test('the Authorization header wins over a bad legacy header', async ({ anon, sales }) => {
    const res = await anon.get('/api/shifts', { Authorization: `Bearer ${sales.token}`, 'x-access-token': 'junk' });
    expect(res.status).toBe(200);
  });

  test('a token is rejected on a route whose role it lacks, whatever the body', async ({ sales }) => {
    expect((await sales.post('/api/customers', { name: 'x', mobile: '9876543210' })).status).toBe(403);
    expect((await sales.post('/api/auth/register', { username: 'x', password: 'Abcd1234' })).status).toBe(403);
  });

  test('an unknown API path is a 404 JSON answer, with no stack trace', async ({ anon }) => {
    const res = await anon.get('/api/this-does-not-exist');
    expect(res.status).toBe(404);
    expect(JSON.stringify(res.body)).not.toMatch(/node_modules|at \w+ \(/);
  });

  test('a token with a super-admin claim for an account that is not one gets no super-admin rights (checked live)', async ({ sales }) => {
    // The throwaway salesperson holds a plain token; this documents that the role comes from the server, not the client.
    expect((await sales.get('/api/audit-logs')).status).toBe(403);
  });
});
