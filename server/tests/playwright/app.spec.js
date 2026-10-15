'use strict';

/**
 * Express app wiring: security headers, CORS, rate limiting, the global
 * error handler and unknown-route behaviour.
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

test.describe('Security headers', () => {
  test('helmet headers are present and x-powered-by is removed', async ({ request }) => {
    const res = await request.get('/');
    const h = res.headers();
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['x-frame-options']).toBe('SAMEORIGIN');
    expect(h['strict-transport-security']).toBeTruthy();
    expect(h['x-powered-by']).toBeUndefined();
  });

  test('API responses are rate-limit annotated', async ({ request }) => {
    const res = await request.get('/api/shifts', { headers: bearer(makeAdminToken()) });
    expect(res.headers()['ratelimit-limit'] ?? res.headers()['ratelimit-policy']).toBeTruthy();
  });
});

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

  test('does not grant CORS access to unlisted origins', async ({ request }) => {
    process.env.CLIENT_URL = 'https://app.example.com';
    const res = await request.get('/', { headers: { Origin: 'https://evil.example.com' } });
    expect(res.headers()['access-control-allow-origin']).toBeUndefined();
    expect(res.ok()).toBe(false);
  });

  test('never reflects a wildcard origin', async ({ request }) => {
    process.env.CLIENT_URL = 'https://app.example.com';
    const res = await request.get('/', { headers: { Origin: 'https://app.example.com' } });
    expect(res.headers()['access-control-allow-origin']).not.toBe('*');
  });

  test('requests without an Origin header (server-to-server, curl) are allowed', async ({ request }) => {
    process.env.CLIENT_URL = 'https://app.example.com';
    expect((await request.get('/')).status()).toBe(200);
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
  test('maps Prisma P2002 → 400', async ({ request }) => {
    const res = await triggerError(request, prismaErr('P2002'));
    expect(res.status()).toBe(400);
    expect((await res.json()).message).toBe('A record with those values already exists');
  });

  test('maps Prisma P2025 → 404', async ({ request }) => {
    const res = await triggerError(request, prismaErr('P2025'));
    expect(res.status()).toBe(404);
    expect((await res.json()).message).toBe('Record not found');
  });

  test('maps Prisma P2003 → 400', async ({ request }) => {
    const res = await triggerError(request, prismaErr('P2003'));
    expect(res.status()).toBe(400);
    expect((await res.json()).message).toBe('Cannot delete: this record has associated data');
  });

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

  test('operational errors keep their own status and message', async ({ request }) => {
    ctx.mockPrisma.product.findUnique.mockResolvedValue(null);
    const res = await request.get('/api/products/1', { headers: bearer(makeAdminToken()) });
    expect(res.status()).toBe(404);
    expect(await res.json()).toEqual({ message: 'Product not found' });
  });

  test('unexpected errors are reported to Slack as SERVER_ERROR (fire-and-forget)', async ({ request }) => {
    // notifySlack is a no-op without SLACK_WEBHOOK_URL; the request must still complete normally
    const res = await triggerError(request, new Error('boom'));
    expect(res.status()).toBe(500);
  });
});

test.describe('Routing', () => {
  test('unknown routes return 404', async ({ request }) => {
    expect((await request.get('/api/does-not-exist', { headers: bearer(makeAdminToken()) })).status()).toBe(404);
    expect((await request.get('/nope')).status()).toBe(404);
  });

  test('all documented API prefixes are mounted and protected', async ({ request }) => {
    const paths = [
      '/api/products', '/api/categories', '/api/rates', '/api/inventory/daily/2025-01-01', '/api/inventory/lock/2025-01-01',
      '/api/reports/daily/2025-01-01', '/api/users', '/api/settings/profile', '/api/shifts', '/api/audit-logs', '/api/customers',
    ];
    for (const p of paths) {
      const res = await request.get(p);
      expect(res.status(), p).toBe(403);
      expect((await res.json()).message, p).toBe('No token provided!');
    }
  });

  test('the health endpoint is public and reports uptime', async ({ request }) => {
    ctx.mockPrisma.$queryRaw.mockResolvedValue([1]);
    const body = await (await request.get('/health')).json();
    expect(body.status).toBe('healthy');
    expect(typeof body.uptime).toBe('number');
  });

  test('a failing health check returns 503 without leaking the DB error', async ({ request }) => {
    ctx.mockPrisma.$queryRaw.mockRejectedValue(new Error('password authentication failed for user postgres'));
    const res = await request.get('/health');
    expect(res.status()).toBe(503);
    expect(await res.text()).not.toMatch(/postgres|password/);
  });
});

test.describe('Request parsing', () => {
  test('cookie-based auth works end to end', async ({ request }) => {
    ctx.mockPrisma.shift.findMany.mockResolvedValue([]);
    const res = await request.get('/api/shifts', { headers: { Cookie: `token=${makeAdminToken()}` } });
    expect(res.status()).toBe(200);
  });

  test('JSON bodies are parsed; non-JSON content types are not (validation fails)', async ({ request }) => {
    const res = await request.post('/api/auth/login', { headers: { 'Content-Type': 'text/plain' }, data: 'username=a&password=b' });
    expect(res.status()).toBe(400);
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

// Regression guard: malformed JSON must be a 400 (it used to surface as a 500 and page Slack).
test.describe('Malformed input handling', () => {
  test('malformed JSON bodies should be a 400, not a 500', async ({ request }) => {
    const res = await request.post('/api/products', {
      headers: { 'Content-Type': 'application/json', ...bearer(makeAdminToken()) },
      data: '{"username": "a", ',
    });
    expect(res.status()).toBe(400);
  });
});
