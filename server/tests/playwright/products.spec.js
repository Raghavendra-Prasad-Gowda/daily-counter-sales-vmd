'use strict';

/**
 * Products API Tests
 * Suite: Product Management Routes (/api/products)
 *
 * Covers: GET, POST, PUT, DELETE /api/products, PATCH /api/products/reorder
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');
const { recorder } = require('../helpers/fixtures');

const { test, ctx, makeAdminToken, makeSalespersonToken } = setupSuite();

// ─── GET /api/products ────────────────────────────────────────────────────────

test.describe('GET /api/products', () => {




});

// ─── GET /api/products/:id ────────────────────────────────────────────────────

test.describe('GET /api/products/:id', () => {



});

// ─── POST /api/products ───────────────────────────────────────────────────────

test.describe('POST /api/products', () => {





  test('returns 400 before writing when an active product already has the name', async ({ request }) => {
    const finder = recorder(async () => ({ id: 3 }));
    ctx.mockPrisma.product.findFirst.mockImplementation(finder);
    const res = await request.post('/api/products', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { name: ' milk ', unit: 'Litres' },
    });
    expect(res.status()).toBe(400);
    expect((await res.json()).message).toBe('A product with that name already exists');
    expect(finder.calls[0][0].where).toMatchObject({ is_active: true, name: { equals: 'milk', mode: 'insensitive' } });
  });

});

// ─── PUT /api/products/:id ────────────────────────────────────────────────────

test.describe('PUT /api/products/:id', () => {


  test('returns 200 when admin updates a product', async ({ request }) => {
    const updated = { id: 1, name: 'Milk Updated', unit: 'Liters', is_active: true, category: null };
    ctx.mockPrisma.product.findUnique.mockResolvedValue({ id: 1, name: 'Milk', unit: 'Liters', category_id: null, is_active: true });
    ctx.mockPrisma.$transaction.mockImplementation(async (cb) => {
      const tx = {
        product: { update: async () => updated },
        rateSheet: { updateMany: async () => {} },
        auditLog: { create: async () => ({}) },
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

});

// ─── DELETE /api/products/:id ─────────────────────────────────────────────────

test.describe('DELETE /api/products/:id', () => {



});

// ─── PATCH /api/products/reorder ──────────────────────────────────────────────

test.describe('PATCH /api/products/reorder', () => {



});
