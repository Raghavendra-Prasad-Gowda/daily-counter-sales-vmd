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



});

// ─── DELETE /api/categories/:id ───────────────────────────────────────────────

test.describe('DELETE /api/categories/:id', () => {



});

// ─── PATCH /api/categories/reorder ───────────────────────────────────────────

test.describe('PATCH /api/categories/reorder', () => {



});
