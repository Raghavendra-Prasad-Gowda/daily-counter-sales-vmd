'use strict';

/**
 * Categories API Tests
 * Suite: Category Management Routes (/api/categories)
 *
 * Covers: GET, POST, PUT, DELETE /api/categories, PATCH /api/categories/reorder
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');

const { test, ctx, makeAdminToken, makeSalespersonToken } = setupSuite();

test.beforeEach(() => {
  // Default $transaction runs callbacks through a mock tx
  ctx.mockPrisma.$transaction.mockImplementation(async (cbOrArray) => {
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
    ctx.mockPrisma.category.findMany.mockResolvedValue(categories);

    const res = await request.get('/api/categories', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual(categories);
  });

  test('salesperson can access categories', async ({ request }) => {
    ctx.mockPrisma.category.findMany.mockResolvedValue([]);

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
    ctx.mockPrisma.category.aggregate.mockResolvedValue({ _max: { display_order: 2 } });
    ctx.mockPrisma.category.create.mockResolvedValue(created);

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

  test('returns 400 when category name already exists (P2002)', async ({ request }) => {
    ctx.mockPrisma.category.aggregate.mockResolvedValue({ _max: { display_order: 0 } });
    const dupError = Object.assign(new Error('Duplicate'), { code: 'P2002' });
    ctx.mockPrisma.category.create.mockRejectedValue(dupError);

    const res = await request.post('/api/categories', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { name: 'Dairy' },
    });

    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toMatch(/already exists/i);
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
    ctx.mockPrisma.category.findUnique.mockResolvedValue({ id: 1, name: 'Dairy', description: null, is_active: true });
    ctx.mockPrisma.$transaction.mockImplementation(async (cbOrArray) => {
      if (typeof cbOrArray === 'function') {
        const tx = {
          category: { update: async () => updated },
          product: { findMany: async () => [], updateMany: async () => ({ count: 0 }) },
          rateSheet: { updateMany: async () => ({ count: 0 }) },
          auditLog: { create: async () => ({}) },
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

  test('returns 404 when category is not found', async ({ request }) => {
    const notFound = Object.assign(new Error('Not found'), { code: 'P2025' });
    ctx.mockPrisma.$transaction.mockRejectedValue(notFound);

    const res = await request.put('/api/categories/999', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { name: 'X' },
    });

    expect(res.status()).toBe(404);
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
    ctx.mockPrisma.category.findUnique.mockResolvedValue({ id: 1, name: 'Dairy', description: null, is_active: true });
    ctx.mockPrisma.$transaction.mockImplementation(async (cbOrArray) => {
      if (typeof cbOrArray === 'function') {
        const tx = {
          category: { update: async () => archived },
          product: { findMany: async () => [], updateMany: async () => ({ count: 0 }) },
          rateSheet: { updateMany: async () => ({ count: 0 }) },
          auditLog: { create: async () => ({}) },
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

  test('returns 404 when category is not found', async ({ request }) => {
    const notFound = Object.assign(new Error('Not found'), { code: 'P2025' });
    ctx.mockPrisma.$transaction.mockRejectedValue(notFound);

    const res = await request.delete('/api/categories/999', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(404);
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
    ctx.mockPrisma.$transaction.mockResolvedValue([]);

    const res = await request.patch('/api/categories/reorder', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { categoryOrders: [{ id: 1, display_order: 2 }, { id: 2, display_order: 1 }] },
    });

    expect(res.status()).toBe(200);
  });

  test('returns 400 when categoryOrders is empty', async ({ request }) => {
    const res = await request.patch('/api/categories/reorder', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { categoryOrders: [] },
    });

    expect(res.status()).toBe(400);
  });
});
