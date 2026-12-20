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
});

// ─── GET /health ──────────────────────────────────────────────────────────────

test.describe('GET /health', () => {

  test('returns 503 with unhealthy status when database is unreachable', async ({ request }) => {
    ctx.mockPrisma.$queryRaw.mockRejectedValue(new Error('Connection refused'));

    const res = await request.get('/health');
    expect(res.status()).toBe(503);
    const body = await res.json();
    expect(body.status).toBe('unhealthy');
  });
});
