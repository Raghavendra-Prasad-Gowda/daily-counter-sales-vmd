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


});

// ─── POST /api/categories ─────────────────────────────────────────────────────

test.describe('POST /api/categories', () => {




});

// ─── PUT /api/categories/:id ──────────────────────────────────────────────────

test.describe('PUT /api/categories/:id', () => {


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

});

// ─── DELETE /api/categories/:id ───────────────────────────────────────────────

test.describe('DELETE /api/categories/:id', () => {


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

});

// ─── PATCH /api/categories/reorder ───────────────────────────────────────────

test.describe('PATCH /api/categories/reorder', () => {



});
