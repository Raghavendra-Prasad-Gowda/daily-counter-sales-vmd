'use strict';

/**
 * Rates API Tests
 * Suite: Rate Sheet Routes (/api/rates)
 *
 * Covers: GET, POST, PUT, DELETE /api/rates
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');

const { test, ctx, makeAdminToken, makeSuperAdminToken, makeSalespersonToken } = setupSuite();

test.beforeEach(() => {
  ctx.mockPrisma.product.findUnique.mockResolvedValue({ id: 1, name: 'Milk', is_active: true });
});

// ─── GET /api/rates ───────────────────────────────────────────────────────────

test.describe('GET /api/rates', () => {

  test('returns 200 with rates for an authenticated user', async ({ request }) => {
    const rates = [{ id: 1, rate: 50, is_current: true }];
    ctx.mockPrisma.rateSheet.findMany.mockResolvedValue(rates);

    const res = await request.get('/api/rates', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(200);
  });

  test('salesperson can access rates', async ({ request }) => {
    ctx.mockPrisma.rateSheet.findMany.mockResolvedValue([]);

    const res = await request.get('/api/rates', {
      headers: { Authorization: `Bearer ${makeSalespersonToken()}` },
    });

    expect(res.status()).toBe(200);
  });
});

// ─── POST /api/rates ──────────────────────────────────────────────────────────

test.describe('POST /api/rates', () => {


  test('returns 201 when admin creates a rate', async ({ request }) => {
    const created = { id: 1, product_id: 1, purchase_price: 40, selling_price: 50, is_current: true };
    ctx.mockPrisma.$transaction.mockImplementation(async (cb) => {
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




});

// ─── PUT /api/rates/:id ───────────────────────────────────────────────────────

test.describe('PUT /api/rates/:id', () => {


  test('returns 200 when admin updates a rate', async ({ request }) => {
    const existing = {
      id: 1,
      product_id: 1,
      purchase_price: 40,
      selling_price: 50,
      effective_date: new Date('2025-01-01'),
      is_current: true,
    };
    ctx.mockPrisma.rateSheet.findUnique.mockResolvedValue(existing);
    ctx.mockPrisma.rateSheet.update.mockResolvedValue({ ...existing, selling_price: 60 });

    const res = await request.put('/api/rates/1', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { selling_price: 60 },
    });

    expect(res.status()).toBe(200);
  });

  test('returns 404 when rate is not found', async ({ request }) => {
    ctx.mockPrisma.rateSheet.findUnique.mockResolvedValue(null);

    const res = await request.put('/api/rates/999', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
      data: { selling_price: 60 },
    });

    expect(res.status()).toBe(404);
  });
});

// ─── DELETE /api/rates/:id ────────────────────────────────────────────────────

test.describe('DELETE /api/rates/:id', () => {


  test('returns 200 when admin deactivates a rate', async ({ request }) => {
    ctx.mockPrisma.rateSheet.update.mockResolvedValue({ id: 1, is_current: false });

    const res = await request.delete('/api/rates/1', {
      headers: { Authorization: `Bearer ${makeAdminToken()}` },
    });

    expect(res.status()).toBe(200);
  });

});
