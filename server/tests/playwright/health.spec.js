'use strict';

/**
 * Health API Tests
 * Suite: Health Check Routes (GET /, GET /health)
 *
 * Covers: GET /, GET /health
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');

const { test, ctx } = setupSuite();

// ─── GET / ────────────────────────────────────────────────────────────────────

test.describe('GET /', () => {
  test('returns 200 with a status message', async ({ request }) => {
    const res = await request.get('/');
    expect(res.status()).toBe(200);
    const text = await res.text();
    expect(text).toMatch(/running/i);
  });
});

// ─── GET /health ──────────────────────────────────────────────────────────────

test.describe('GET /health', () => {
  test('returns 200 with healthy status when database is reachable', async ({ request }) => {
    ctx.mockPrisma.$queryRaw.mockResolvedValue([{ '?column?': 1 }]);

    const res = await request.get('/health');
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('healthy');
    expect(body).toHaveProperty('uptime');
  });

  test('returns 503 with unhealthy status when database is unreachable', async ({ request }) => {
    ctx.mockPrisma.$queryRaw.mockRejectedValue(new Error('Connection refused'));

    const res = await request.get('/health');
    expect(res.status()).toBe(503);
    const body = await res.json();
    expect(body.status).toBe('unhealthy');
  });
});
