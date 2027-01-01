'use strict';

/**
 * Express app wiring a live server cannot be reconfigured for: CORS from CLIENT_URL, the
 * global error handler's Prisma mapping and dev-only stack, and the login rate limit.
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');
const { bearer, recorder } = require('../helpers/fixtures');

const { test, ctx, makeAdminToken } = setupSuite();

const prismaErr = (code) => Object.assign(new Error(`prisma ${code}`), { code });
/** GET /api/products/1 reaches prisma.product.findUnique, so rejecting it exercises the error handler. */
const triggerError = (request, err) => {
  ctx.mockPrisma.product.findUnique.mockRejectedValue(err);
  return request.get('/api/products/1', { headers: bearer(makeAdminToken()) });
};

test.describe('CORS', () => {
  const original = process.env.CLIENT_URL;
  test.afterEach(() => {
    if (original === undefined) delete process.env.CLIENT_URL; else process.env.CLIENT_URL = original;
  });

  test('allows configured origins with credentials', async ({ request }) => {
    process.env.CLIENT_URL = 'https://app.example.com,https://admin.example.com';
    for (const origin of ['https://app.example.com', 'https://admin.example.com']) {
      const res = await request.get('/', { headers: { Origin: origin } });
      expect(res.status()).toBe(200);
      expect(res.headers()['access-control-allow-origin']).toBe(origin);
      expect(res.headers()['access-control-allow-credentials']).toBe('true');
    }
  });

  test('defaults to the Vite dev origin when CLIENT_URL is unset', async ({ request }) => {
    delete process.env.CLIENT_URL;
    const res = await request.get('/', { headers: { Origin: 'http://localhost:5173' } });
    expect(res.headers()['access-control-allow-origin']).toBe('http://localhost:5173');
  });

  test('refuses an unknown origin with 403', async ({ request }) => {
    process.env.CLIENT_URL = 'https://app.example.com';
    const res = await request.get('/', { headers: { Origin: 'https://evil.example.com' } });
    expect(res.status()).toBe(403);
    expect(res.headers()['access-control-allow-origin']).toBeUndefined();
  });

  test('answers pre-flight OPTIONS requests with 200', async ({ request }) => {
    process.env.CLIENT_URL = 'https://app.example.com';
    const res = await request.fetch('/api/products', {
      method: 'OPTIONS',
      headers: { Origin: 'https://app.example.com', 'Access-Control-Request-Method': 'POST' },
    });
    expect(res.status()).toBe(200);
    expect(res.headers()['access-control-allow-methods']).toMatch(/POST/);
  });
});

test.describe('Global error handler', () => {
  for (const [code, status, message] of [
    ['P2002', 400, 'A record with those values already exists'],
    ['P2025', 404, 'Record not found'],
    ['P2003', 400, 'Cannot delete: this record has associated data'],
  ]) {
    test(`maps Prisma ${code} → ${status}`, async ({ request }) => {
      const res = await triggerError(request, prismaErr(code));
      expect(res.status()).toBe(status);
      expect((await res.json()).message).toBe(message);
    });
  }

  test('unknown Prisma codes and plain errors become a generic 500 without leaking details', async ({ request }) => {
    for (const err of [prismaErr('P9999'), new Error('secret internal detail: password=hunter2')]) {
      const res = await triggerError(request, err);
      expect(res.status()).toBe(500);
      const text = await res.text();
      expect(JSON.parse(text)).toEqual({ message: 'Internal Server Error' });
      expect(text).not.toMatch(/hunter2|stack|prisma P9999/);
    }
  });

  test('exposes the stack only in development', async ({ request }) => {
    const original = process.env.NODE_ENV;
    process.env.NODE_ENV = 'development';
    try {
      const res = await triggerError(request, new Error('dev only'));
      const body = await res.json();
      expect(body.message).toBe('Internal Server Error');
      expect(body.stack).toContain('dev only');
    } finally {
      process.env.NODE_ENV = original;
    }
  });
});

// Keep this block LAST: it exhausts the 20/hour login limiter for this app instance.
test.describe('Login rate limiting', () => {
  test('login attempts beyond 20 per hour are rejected with 429', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue(null);
    ctx.mockPrisma.auditLog.create.mockImplementation(recorder());
    // Earlier tests in this file may already have used a few slots of the window.
    const statuses = [];
    for (let i = 0; i < 25; i++) {
      const res = await request.post('/api/auth/login', { data: { username: 'x', password: 'y' } });
      statuses.push(res.status());
    }
    const firstBlocked = statuses.indexOf(429);
    expect(firstBlocked).toBeGreaterThan(14);
    expect(firstBlocked).toBeLessThanOrEqual(20);
    expect(statuses.slice(0, firstBlocked).every((s) => s === 401)).toBe(true);
    expect(statuses.slice(firstBlocked).every((s) => s === 429)).toBe(true);

    const blocked = await request.post('/api/auth/login', { data: { username: 'x', password: 'y' } });
    expect((await blocked.json()).message).toMatch(/too many login attempts/i);
  });
});


test.describe('CSRF protection for cookie sessions', () => {
  const cookie = 'token=abc; csrfToken=s3cret';
  const lock = (request, headers) => request.post('/api/inventory/lock/2025-01-01', { headers });

  test('a cookie-only write without the matching token is refused', async ({ request }) => {
    for (const extra of [{}, { 'X-CSRF-Token': 'wrong!' }]) {
      const res = await lock(request, { Cookie: cookie, ...extra });
      expect(res.status()).toBe(403);
      expect((await res.json()).message).toBe('CSRF token missing or invalid');
    }
  });

  test('the matching token, a header credential, a read or signing in are not affected', async ({ request }) => {
    const passed = await lock(request, { Cookie: cookie, 'X-CSRF-Token': 's3cret' });
    expect(passed.status()).toBe(401); // reached verifyToken, which rejects the fake session
    expect((await lock(request, { Cookie: cookie, Authorization: 'Bearer abc' })).status()).toBe(401);
    expect((await request.get('/api/shifts', { headers: { Cookie: cookie } })).status()).toBe(401);
    const login = await request.post('/api/auth/login', { headers: { Cookie: cookie }, data: {} });
    expect(login.status()).not.toBe(403); // may be 400 or rate limited (429)
  });
});
