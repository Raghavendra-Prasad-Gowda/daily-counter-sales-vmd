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


  test('returns 200 with product list for authenticated user', async ({ request }) => {
    const products = [{ id: 1, name: 'Milk', is_active: true }];
    ctx.mockPrisma.product.findMany.mockResolvedValue(products);

    const res = await request.get('/api/products', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual(products);
  });

  test('salesperson can access the products list', async ({ request }) => {
    ctx.mockPrisma.product.findMany.mockResolvedValue([]);

    const res = await request.get('/api/products', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(200);
  });

  test('returns all products including inactive when active=all', async ({ request }) => {
    const products = [
      { id: 1, name: 'Milk', is_active: true },
      { id: 2, name: 'Old Product', is_active: false },
    ];
    ctx.mockPrisma.product.findMany.mockResolvedValue(products);

    const res = await request.get('/api/products?active=all', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual(products);
  });
});

// ─── GET /api/products/:id ────────────────────────────────────────────────────

test.describe('GET /api/products/:id', () => {

  test('returns 200 with the product when found', async ({ request }) => {
    const product = { id: 1, name: 'Milk' };
    ctx.mockPrisma.product.findUnique.mockResolvedValue(product);

    const res = await request.get('/api/products/1', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual(product);
  });


});

// ─── POST /api/products ───────────────────────────────────────────────────────

test.describe('POST /api/products', () => {


  test('returns 201 when admin creates a product', async ({ request }) => {
    const created = { id: 7, name: 'Paneer', unit: 'Kilograms', category: null };
    ctx.mockPrisma.product.aggregate.mockResolvedValue({ _max: { display_order: 2 } });
    ctx.mockPrisma.$transaction.mockImplementation(async (cb) => {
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

  test('returns 400 when product name already exists (P2002)', async ({ request }) => {
    ctx.mockPrisma.product.aggregate.mockResolvedValue({ _max: { display_order: 0 } });
    const dupError = Object.assign(new Error('Duplicate'), { code: 'P2002' });
    ctx.mockPrisma.$transaction.mockRejectedValue(dupError);

    const res = await request.post('/api/products', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { name: 'Milk', unit: 'Litres' },
    });

    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toMatch(/already exists/i);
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


  test('returns 200 when admin archives a product', async ({ request }) => {
    ctx.mockPrisma.product.findUnique.mockResolvedValue({ id: 1, name: 'Milk', unit: 'Liters', category_id: null, is_active: true });
    ctx.mockPrisma.$transaction.mockResolvedValue([{ id: 1, is_active: false }, { count: 1 }]);

    const res = await request.delete('/api/products/1', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
  });

});

// ─── PATCH /api/products/reorder ──────────────────────────────────────────────

test.describe('PATCH /api/products/reorder', () => {



});
