'use strict';

/**
 * Health API Tests
 * Suite: Health Check Routes (GET /, GET /health)
 *
 * Covers: GET /, GET /health
 */

process.env.JWT_SECRET = 'test-secret-for-ci';
process.env.NODE_ENV = 'test';

const { test: base, expect } = require('@playwright/test');
const { createMockPrisma } = require('../helpers/create-mock-prisma');
const { createTestServer } = require('../helpers/create-test-server');

let serverBaseURL;
let stopServer;
let mockPrisma;
const mockBcrypt = { hash: async () => 'hashed_password', compare: async () => false };

const test = base.extend({
  request: async ({ playwright }, use) => {
    const ctx = await playwright.request.newContext({ baseURL: serverBaseURL });
    await use(ctx);
    await ctx.dispose();
  },
});

test.beforeAll(async () => {
  mockPrisma = createMockPrisma();
  ({ baseURL: serverBaseURL, stop: stopServer } = await createTestServer(mockPrisma, mockBcrypt));
});

test.afterAll(async () => {
  await stopServer();
});

test.beforeEach(() => {
  mockPrisma.reset();
});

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
    mockPrisma.$queryRaw.mockResolvedValue([{ '?column?': 1 }]);

    const res = await request.get('/health');
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('healthy');
    expect(body).toHaveProperty('uptime');
  });

  test('returns 503 with unhealthy status when database is unreachable', async ({ request }) => {
    mockPrisma.$queryRaw.mockRejectedValue(new Error('Connection refused'));

    const res = await request.get('/health');
    expect(res.status()).toBe(503);
    const body = await res.json();
    expect(body.status).toBe('unhealthy');
  });
});
