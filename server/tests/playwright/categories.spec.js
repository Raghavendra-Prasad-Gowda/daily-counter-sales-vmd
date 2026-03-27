'use strict';

/**
 * Categories API Tests
 * Suite: Category Management Routes (/api/categories)
 *
 * Covers: GET, POST, PUT, DELETE /api/categories, PATCH /api/categories/reorder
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

  // Default $transaction runs callbacks through a mock tx
  mockPrisma.$transaction.mockImplementation(async (cbOrArray) => {
    if (typeof cbOrArray === 'function') {
      const tx = {
        category: { update: async () => ({ id: 1, name: 'Updated', is_active: true }) },
        product: { findMany: async () => [], updateMany: async () => ({ count: 0 }) },
        rateSheet: { updateMany: async () => ({ count: 0 }) },
      };
      return cbOrArray(tx);
    }
    return Promise.all(cbOrArray);
  });
});

// ─── GET /api/categories ──────────────────────────────────────────────────────

test.describe('GET /api/categories', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.get('/api/categories');
    expect(res.status()).toBe(403);
  });

  test('returns 200 with category list for an authenticated user', async ({ request }) => {
    const categories = [{ id: 1, name: 'Dairy', is_active: true }];
    mockPrisma.category.findMany.mockResolvedValue(categories);

    const res = await request.get('/api/categories', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual(categories);
  });

  test('salesperson can access categories', async ({ request }) => {
    mockPrisma.category.findMany.mockResolvedValue([]);

    const res = await request.get('/api/categories', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(200);
  });
});

// ─── POST /api/categories ─────────────────────────────────────────────────────

test.describe('POST /api/categories', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.post('/api/categories', { data: { name: 'Snacks' } });
    expect(res.status()).toBe(403);
  });

  test('returns 403 when salesperson tries to create a category', async ({ request }) => {
    const res = await request.post('/api/categories', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
      data: { name: 'Snacks' },
    });

    expect(res.status()).toBe(403);
    const body = await res.json();
    expect(body.message).toMatch(/require admin/i);
  });

  test('returns 201 when admin creates a category', async ({ request }) => {
    const created = { id: 3, name: 'Snacks', is_active: true };
    mockPrisma.category.aggregate.mockResolvedValue({ _max: { display_order: 2 } });
    mockPrisma.category.create.mockResolvedValue(created);

    const res = await request.post('/api/categories', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { name: 'Snacks' },
    });

    expect(res.status()).toBe(201);
    const body = await res.json();
    expect(body.name).toBe('Snacks');
  });

  test('returns 400 when name is missing', async ({ request }) => {
    const res = await request.post('/api/categories', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: {},
    });

    expect(res.status()).toBe(400);
  });
});

// ─── PUT /api/categories/:id ──────────────────────────────────────────────────

test.describe('PUT /api/categories/:id', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.put('/api/categories/1', { data: { name: 'Updated' } });
    expect(res.status()).toBe(403);
  });

  test('returns 403 when salesperson tries to update a category', async ({ request }) => {
    const res = await request.put('/api/categories/1', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
      data: { name: 'Updated' },
    });

    expect(res.status()).toBe(403);
  });

  test('returns 200 when admin updates a category', async ({ request }) => {
    const updated = { id: 1, name: 'Updated Dairy', is_active: true };
    mockPrisma.$transaction.mockImplementation(async (cbOrArray) => {
      if (typeof cbOrArray === 'function') {
        const tx = {
          category: { update: async () => updated },
          product: { findMany: async () => [], updateMany: async () => ({ count: 0 }) },
          rateSheet: { updateMany: async () => ({ count: 0 }) },
        };
        return cbOrArray(tx);
      }
      return Promise.all(cbOrArray);
    });

    const res = await request.put('/api/categories/1', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { name: 'Updated Dairy' },
    });

    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.name).toBe('Updated Dairy');
  });
});

// ─── DELETE /api/categories/:id ───────────────────────────────────────────────

test.describe('DELETE /api/categories/:id', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.delete('/api/categories/1');
    expect(res.status()).toBe(403);
  });

  test('returns 403 when salesperson tries to archive a category', async ({ request }) => {
    const res = await request.delete('/api/categories/1', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(403);
  });

  test('returns 200 when admin archives a category', async ({ request }) => {
    const archived = { id: 1, name: 'Dairy', is_active: false };
    mockPrisma.$transaction.mockImplementation(async (cbOrArray) => {
      if (typeof cbOrArray === 'function') {
        const tx = {
          category: { update: async () => archived },
          product: { findMany: async () => [], updateMany: async () => ({ count: 0 }) },
          rateSheet: { updateMany: async () => ({ count: 0 }) },
        };
        return cbOrArray(tx);
      }
      return Promise.all(cbOrArray);
    });

    const res = await request.delete('/api/categories/1', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
  });
});

// ─── PATCH /api/categories/reorder ───────────────────────────────────────────

test.describe('PATCH /api/categories/reorder', () => {
  test('returns 403 when no token is provided', async ({ request }) => {
    const res = await request.patch('/api/categories/reorder', {
      data: { categoryOrders: [{ id: 1, display_order: 1 }] },
    });
    expect(res.status()).toBe(403);
  });

  test('returns 403 when salesperson tries to reorder categories', async ({ request }) => {
    const res = await request.patch('/api/categories/reorder', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
      data: { categoryOrders: [{ id: 1, display_order: 1 }] },
    });

    expect(res.status()).toBe(403);
  });

  test('returns 200 when admin reorders categories', async ({ request }) => {
    mockPrisma.$transaction.mockResolvedValue([]);

    const res = await request.patch('/api/categories/reorder', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { categoryOrders: [{ id: 1, display_order: 2 }, { id: 2, display_order: 1 }] },
    });

    expect(res.status()).toBe(200);
  });
});
