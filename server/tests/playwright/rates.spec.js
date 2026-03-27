'use strict';

/**
 * Rates API Tests
 * Suite: Rate Sheet Routes (/api/rates)
 *
 * Covers: GET, POST, PUT, DELETE /api/rates
 */

process.env.JWT_SECRET = 'test-secret-for-ci';
process.env.NODE_ENV = 'test';

const { test: base, expect } = require('@playwright/test');
const jwt = require('jsonwebtoken');
const { createMockPrisma } = require('../helpers/create-mock-prisma');
const { createTestServer } = require('../helpers/create-test-server');

const SECRET = 'test-secret-for-ci';

const makeAdminToken = () =>
  jwt.sign({ id: 1, role: 'admin', isSuperAdmin: false }, SECRET, { expiresIn: '1h' });

const makeSalespersonToken = () =>
  jwt.sign({ id: 2, role: 'salesperson', isSuperAdmin: false }, SECRET, { expiresIn: '1h' });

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
  mockPrisma.product.findUnique.mockResolvedValue({ id: 1, name: 'Milk', is_active: true });
});

// ─── GET /api/rates ───────────────────────────────────────────────────────────

test.describe('GET /api/rates', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.get('/api/rates');
    expect(res.status()).toBe(403);
  });

  test('returns 200 with rates for an authenticated user', async ({ request }) => {
    const rates = [{ id: 1, rate: 50, is_current: true }];
    mockPrisma.rateSheet.findMany.mockResolvedValue(rates);

    const res = await request.get('/api/rates', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(200);
  });

  test('salesperson can access rates', async ({ request }) => {
    mockPrisma.rateSheet.findMany.mockResolvedValue([]);

    const res = await request.get('/api/rates', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(200);
  });
});

// ─── POST /api/rates ──────────────────────────────────────────────────────────

test.describe('POST /api/rates', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.post('/api/rates', {
      data: { product_id: 1, purchase_price: 40, selling_price: 50, effective_date: '2025-01-01' },
    });
    expect(res.status()).toBe(403);
  });

  test('returns 403 when salesperson tries to create a rate', async ({ request }) => {
    const res = await request.post('/api/rates', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
      data: { product_id: 1, purchase_price: 40, selling_price: 50, effective_date: '2025-01-01' },
    });

    expect(res.status()).toBe(403);
    const body = await res.json();
    expect(body.message).toMatch(/require admin/i);
  });

  test('returns 201 when admin creates a rate', async ({ request }) => {
    const created = { id: 1, product_id: 1, purchase_price: 40, selling_price: 50, is_current: true };
    mockPrisma.$transaction.mockImplementation(async (cb) => {
      const tx = {
        rateSheet: {
          updateMany: async () => ({ count: 0 }),
          create: async () => created,
        },
      };
      return cb(tx);
    });

    const res = await request.post('/api/rates', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { product_id: 1, purchase_price: 40, selling_price: 50, effective_date: '2099-01-01' },
    });

    expect(res.status()).toBe(201);
  });

  test('returns 400 when required fields are missing', async ({ request }) => {
    const res = await request.post('/api/rates', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { product_id: 1 },
    });

    expect(res.status()).toBe(400);
  });
});

// ─── PUT /api/rates/:id ───────────────────────────────────────────────────────

test.describe('PUT /api/rates/:id', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.put('/api/rates/1', { data: { selling_price: 60 } });
    expect(res.status()).toBe(403);
  });

  test('returns 403 when salesperson tries to update a rate', async ({ request }) => {
    const res = await request.put('/api/rates/1', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
      data: { selling_price: 60 },
    });

    expect(res.status()).toBe(403);
  });

  test('returns 200 when admin updates a rate', async ({ request }) => {
    const existing = {
      id: 1,
      product_id: 1,
      purchase_price: 40,
      selling_price: 50,
      effective_date: new Date('2025-01-01'),
      is_current: true,
    };
    mockPrisma.rateSheet.findUnique.mockResolvedValue(existing);
    mockPrisma.rateSheet.update.mockResolvedValue({ ...existing, selling_price: 60 });

    const res = await request.put('/api/rates/1', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { selling_price: 60 },
    });

    expect(res.status()).toBe(200);
  });
});

// ─── DELETE /api/rates/:id ────────────────────────────────────────────────────

test.describe('DELETE /api/rates/:id', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.delete('/api/rates/1');
    expect(res.status()).toBe(403);
  });

  test('returns 403 when salesperson tries to deactivate a rate', async ({ request }) => {
    const res = await request.delete('/api/rates/1', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(403);
  });

  test('returns 200 when admin deactivates a rate', async ({ request }) => {
    mockPrisma.rateSheet.update.mockResolvedValue({ id: 1, is_current: false });

    const res = await request.delete('/api/rates/1', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
  });
});
