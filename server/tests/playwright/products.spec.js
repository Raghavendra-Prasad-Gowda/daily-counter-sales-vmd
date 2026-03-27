'use strict';

/**
 * Products API Tests
 * Suite: Product Management Routes (/api/products)
 *
 * Covers: GET, POST, PUT, DELETE /api/products, PATCH /api/products/reorder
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
});

// ─── GET /api/products ────────────────────────────────────────────────────────

test.describe('GET /api/products', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.get('/api/products');
    expect(res.status()).toBe(403);
  });

  test('returns 401 when token is invalid', async ({ request }) => {
    const res = await request.get('/api/products', {
      headers: { Authorization: 'Bearer bad.token' },
    });
    expect(res.status()).toBe(401);
  });

  test('returns 200 with product list for authenticated user', async ({ request }) => {
    const products = [{ id: 1, name: 'Milk', is_active: true }];
    mockPrisma.product.findMany.mockResolvedValue(products);

    const res = await request.get('/api/products', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual(products);
  });

  test('salesperson can access the products list', async ({ request }) => {
    mockPrisma.product.findMany.mockResolvedValue([]);

    const res = await request.get('/api/products', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(200);
  });
});

// ─── GET /api/products/:id ────────────────────────────────────────────────────

test.describe('GET /api/products/:id', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.get('/api/products/1');
    expect(res.status()).toBe(403);
  });

  test('returns 200 with the product when found', async ({ request }) => {
    const product = { id: 1, name: 'Milk' };
    mockPrisma.product.findUnique.mockResolvedValue(product);

    const res = await request.get('/api/products/1', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual(product);
  });

  test('returns 404 when product is not found', async ({ request }) => {
    mockPrisma.product.findUnique.mockResolvedValue(null);

    const res = await request.get('/api/products/999', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(404);
  });

  test('returns 400 for a non-numeric product ID', async ({ request }) => {
    const res = await request.get('/api/products/abc', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(400);
  });
});

// ─── POST /api/products ───────────────────────────────────────────────────────

test.describe('POST /api/products', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.post('/api/products', {
      data: { name: 'Paneer', unit: 'Kilograms' },
    });
    expect(res.status()).toBe(403);
  });

  test('returns 403 when salesperson tries to create a product', async ({ request }) => {
    const res = await request.post('/api/products', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
      data: { name: 'Paneer', unit: 'Kilograms' },
    });

    expect(res.status()).toBe(403);
    const body = await res.json();
    expect(body.message).toMatch(/require admin/i);
  });

  test('returns 201 when admin creates a product', async ({ request }) => {
    const created = { id: 7, name: 'Paneer', unit: 'Kilograms', category: null };
    mockPrisma.product.aggregate.mockResolvedValue({ _max: { display_order: 2 } });
    mockPrisma.$transaction.mockImplementation(async (cb) => {
      const tx = {
        product: { create: async () => created },
        rateSheet: { create: async () => ({}) },
      };
      return cb(tx);
    });

    const res = await request.post('/api/products', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { name: 'Paneer', unit: 'Kilograms' },
    });

    expect(res.status()).toBe(201);
  });

  test('returns 400 when unit is missing', async ({ request }) => {
    const res = await request.post('/api/products', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { name: 'Paneer' },
    });

    expect(res.status()).toBe(400);
  });
});

// ─── PUT /api/products/:id ────────────────────────────────────────────────────

test.describe('PUT /api/products/:id', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.put('/api/products/1', { data: { name: 'Updated' } });
    expect(res.status()).toBe(403);
  });

  test('returns 403 when salesperson tries to update a product', async ({ request }) => {
    const res = await request.put('/api/products/1', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
      data: { name: 'Updated' },
    });

    expect(res.status()).toBe(403);
  });

  test('returns 200 when admin updates a product', async ({ request }) => {
    const updated = { id: 1, name: 'Milk Updated', unit: 'Liters', is_active: true, category: null };
    mockPrisma.$transaction.mockImplementation(async (cb) => {
      const tx = {
        product: { update: async () => updated },
        rateSheet: { updateMany: async () => {} },
      };
      return cb(tx);
    });

    const res = await request.put('/api/products/1', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { name: 'Milk Updated' },
    });

    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.name).toBe('Milk Updated');
  });

  test('returns 404 when product is not found', async ({ request }) => {
    const notFound = Object.assign(new Error('Not found'), { code: 'P2025' });
    mockPrisma.$transaction.mockRejectedValue(notFound);

    const res = await request.put('/api/products/999', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { name: 'X' },
    });

    expect(res.status()).toBe(404);
  });
});

// ─── DELETE /api/products/:id ─────────────────────────────────────────────────

test.describe('DELETE /api/products/:id', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.delete('/api/products/1');
    expect(res.status()).toBe(403);
  });

  test('returns 403 when salesperson tries to archive a product', async ({ request }) => {
    const res = await request.delete('/api/products/1', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(403);
  });

  test('returns 200 when admin archives a product', async ({ request }) => {
    mockPrisma.$transaction.mockResolvedValue([{ id: 1 }, { count: 1 }]);

    const res = await request.delete('/api/products/1', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
  });
});

// ─── PATCH /api/products/reorder ──────────────────────────────────────────────

test.describe('PATCH /api/products/reorder', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.patch('/api/products/reorder', {
      data: { productOrders: [{ id: 1, display_order: 1 }] },
    });
    expect(res.status()).toBe(403);
  });

  test('returns 403 when salesperson tries to reorder products', async ({ request }) => {
    const res = await request.patch('/api/products/reorder', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
      data: { productOrders: [{ id: 1, display_order: 1 }] },
    });

    expect(res.status()).toBe(403);
  });

  test('returns 200 when admin reorders products', async ({ request }) => {
    mockPrisma.$transaction.mockResolvedValue([]);

    const res = await request.patch('/api/products/reorder', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { productOrders: [{ id: 1, display_order: 2 }, { id: 2, display_order: 1 }] },
    });

    expect(res.status()).toBe(200);
  });
});
