import { test, expect } from '../src/fixtures';

test.describe('HTTP edge behaviour', () => {
  test('API responses carry the rate-limit headers', async ({ admin }) => {
    const res = await admin.get('/api/shifts');
    expect(res.status).toBe(200);
    expect(res.headers['ratelimit-limit'] ?? res.headers['ratelimit-policy']).toBeTruthy();
  });

  test('every API prefix is mounted and refuses a request with no token', async ({ anon }) => {
    const paths = [
      '/api/products', '/api/categories', '/api/rates', '/api/inventory/daily/2025-01-01', '/api/inventory/lock/2025-01-01',
      '/api/reports/daily/2025-01-01', '/api/users', '/api/settings/profile', '/api/shifts', '/api/audit-logs', '/api/customers',
      '/api/sales-credit/customers',
    ];
    for (const path of paths) {
      const res = await anon.get(path);
      expect(res.status, path).toBe(403);
      expect(res.body.message, path).toBe('No token provided!');
    }
  });

  test('the health endpoint is public and reports its uptime', async ({ anon }) => {
    const res = await anon.get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('healthy');
    expect(typeof res.body.uptime).toBe('number');
  });

  test('a state-changing request that relies on the cookie needs the CSRF token', async ({ anon, run }) => {
    const session = run.salesLogin!.setCookie.match(/token=[^;]+/)![0];
    const refused = await anon.post('/api/auth/logout', {}, { Cookie: session });
    expect(refused.status).toBe(403);
    expect(refused.body.message).toBe('CSRF token missing or invalid');
  });

  test('the sign-in cookie alone authenticates a request', async ({ anon, run }) => {
    test.skip(!run.salesLogin, 'E2E admin credentials are not configured');
    const cookie = run.salesLogin!.setCookie.split(';')[0];
    const res = await anon.get('/api/shifts', { Cookie: cookie });
    expect(res.status).toBe(200);
  });

  test('a request with no Origin header (server to server) is allowed', async ({ admin }) => {
    const res = await admin.get('/api/shifts');
    expect(res.status).toBe(200);
  });
});
