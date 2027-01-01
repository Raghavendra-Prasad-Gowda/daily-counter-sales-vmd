import crypto from 'node:crypto';
import { test, expect } from '../src/fixtures';

const b64 = (o: unknown) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');

/** A JWT signed with a secret the server does not have. */
function forge(payload: Record<string, unknown>, alg: 'HS256' | 'none' = 'HS256'): string {
  const head = b64({ alg, typ: 'JWT' });
  const body = b64(payload);
  if (alg === 'none') return `${head}.${body}.`;
  const sig = crypto.createHmac('sha256', 'not-the-real-secret').update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${sig}`;
}

const now = () => Math.floor(Date.now() / 1000);

test.describe('Security', () => {
  test('a token signed with the wrong secret is refused, even when it claims to be a super admin', async ({ anon }) => {
    const token = forge({ id: 1, role: 'admin', isSuperAdmin: true, iat: now(), exp: now() + 3600 });
    const res = await anon.get('/api/users', { Authorization: `Bearer ${token}` });
    expect(res.status).toBe(401);
  });

  test('an unsigned (alg: none) token is refused', async ({ anon }) => {
    const token = forge({ id: 1, role: 'admin', isSuperAdmin: true, iat: now(), exp: now() + 3600 }, 'none');
    const res = await anon.get('/api/users', { Authorization: `Bearer ${token}` });
    expect(res.status).toBe(401);
  });

  test('an expired forged token is refused', async ({ anon }) => {
    const token = forge({ id: 1, role: 'admin', iat: now() - 7200, exp: now() - 3600 });
    const res = await anon.get('/api/products', { Authorization: `Bearer ${token}` });
    expect(res.status).toBe(401);
  });

  test('an Authorization header without a bearer token is refused', async ({ anon }) => {
    const res = await anon.get('/api/products', { Authorization: 'Bearer' });
    expect(res.status).toBe(403);
    expect(res.body.message).toBe('No token provided!');
  });

  test('errors carry no stack trace, file path or SQL', async ({ admin }) => {
    const responses = [
      await admin.get('/api/products/abc'),
      await admin.get('/api/products/99999999'),
      await admin.post('/api/products', {}),
      await admin.get('/api/this-route-does-not-exist'),
    ];
    for (const res of responses) {
      const text = JSON.stringify(res.body);
      expect(text).not.toMatch(/node_modules|\.js:\d+|at .*\(|prisma|select .* from/i);
      expect(res.status).toBeLessThan(500);
    }
  });

  test('a cross-origin request from an unknown site is not allowed by CORS', async ({ anon }) => {
    const res = await anon.get('/health', { Origin: 'https://evil.example.com' });
    expect(res.headers['access-control-allow-origin']).not.toBe('https://evil.example.com');
    expect(res.headers['access-control-allow-origin']).not.toBe('*');
    expect(res.status).toBe(403);
  });

  test('SQL-looking input in a login name is just a failed login', async ({ anon }) => {
    const res = await anon.post('/api/auth/login', { username: "admin' OR '1'='1", password: "x' OR '1'='1" });
    expect(res.status).toBe(401);
  });
});
