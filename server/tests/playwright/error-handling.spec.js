'use strict';

/**
 * Global error handler and constraint-race handling.
 *
 * The handler must map operational errors and known Prisma codes to client
 * errors, and must never leak internals (message, stack, details) on a 500.
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');
const { installFakeDb, standardSeed } = require('../helpers/fake-db');

const { test, ctx, makeAdminToken, makeSuperAdminToken } = setupSuite();

const adminAuth = () => ({ Authorization: `Bearer ${makeAdminToken()}` });
const prismaError = (code) => Object.assign(new Error(`Prisma ${code} internal detail: table "products" column "secret"`), { code });

test.beforeEach(() => {
  installFakeDb(ctx.mockPrisma, standardSeed());
});

test.describe('global error handler', () => {
  test('unexpected errors become a generic 500 with no message, stack or details', async ({ request }) => {
    ctx.mockPrisma.category.findMany.mockRejectedValue(new Error('connection to db.internal.example:5432 refused'));
    const res = await request.get('/api/categories', { headers: adminAuth() });
    expect(res.status()).toBe(500);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ message: 'Internal Server Error' });
    expect(text).not.toMatch(/db\.internal|stack|refused/);
  });

  test('Prisma P2002 → 400, P2025 → 404, P2003 → 400 with friendly, non-leaky messages', async ({ request }) => {
    const expectations = [
      ['P2002', 400, /already exists/i],
      ['P2025', 404, /not found/i],
      ['P2003', 400, /associated data/i],
    ];
    for (const [code, status, pattern] of expectations) {
      ctx.mockPrisma.category.findMany.mockRejectedValue(prismaError(code));
      const res = await request.get('/api/categories', { headers: adminAuth() });
      expect(res.status(), code).toBe(status);
      const body = await res.json();
      expect(body.message).toMatch(pattern);
      expect(JSON.stringify(body)).not.toMatch(/secret|internal detail/);
    }
  });

  test('an unknown Prisma code is treated as a 500', async ({ request }) => {
    ctx.mockPrisma.category.findMany.mockRejectedValue(prismaError('P9999'));
    expect((await request.get('/api/categories', { headers: adminAuth() })).status()).toBe(500);
  });

  test('malformed JSON is a 400 (client error), not a 500', async ({ request }) => {
    const res = await request.post('/api/categories', {
      headers: { ...adminAuth(), 'Content-Type': 'application/json' },
      data: '{"name": ',
    });
    expect(res.status()).toBe(400);
    expect((await res.json()).message).toMatch(/invalid json/i);
  });

  test('an oversized body is a 413', async ({ request }) => {
    const res = await request.post('/api/categories', {
      headers: { ...adminAuth(), 'Content-Type': 'application/json' },
      data: JSON.stringify({ name: 'x'.repeat(200 * 1024) }),
    });
    expect(res.status()).toBe(413);
  });

  test('security headers are set (helmet)', async ({ request }) => {
    const res = await request.get('/');
    expect(res.headers()['x-content-type-options']).toBe('nosniff');
    expect(res.headers()['x-powered-by']).toBeUndefined();
  });
});

test.describe('concurrent-modification races (record vanishes between read and write)', () => {
  test('product update/delete → 404 when the row disappears mid-request', async ({ request }) => {
    ctx.mockPrisma.product.findUnique.mockResolvedValue({ id: 1, name: 'x', type: null, unit: 'pkt', category_id: null, is_active: true });
    ctx.mockPrisma.$transaction.mockRejectedValue(prismaError('P2025'));
    expect((await request.put('/api/products/1', { headers: adminAuth(), data: { name: 'y' } })).status()).toBe(404);
    expect((await request.delete('/api/products/1', { headers: adminAuth() })).status()).toBe(404);
  });

  test('product create surfaces non-duplicate failures as a generic 500', async ({ request }) => {
    ctx.mockPrisma.product.aggregate.mockResolvedValue({ _max: { display_order: 0 } });
    ctx.mockPrisma.$transaction.mockRejectedValue(new Error('deadlock detected'));
    const res = await request.post('/api/products', { headers: adminAuth(), data: { name: 'New', unit: 'pkt' } });
    expect(res.status()).toBe(500);
    expect(await res.text()).not.toMatch(/deadlock/);
  });

  test('category update/delete → 404 on a vanished row; create surfaces unexpected errors as 500', async ({ request }) => {
    ctx.mockPrisma.category.findUnique.mockResolvedValue({ id: 1, name: 'Milk', description: null, is_active: true });
    ctx.mockPrisma.$transaction.mockRejectedValue(prismaError('P2025'));
    expect((await request.put('/api/categories/1', { headers: adminAuth(), data: { name: 'z' } })).status()).toBe(404);
    expect((await request.delete('/api/categories/1', { headers: adminAuth() })).status()).toBe(404);

    ctx.mockPrisma.category.aggregate.mockResolvedValue({ _max: { display_order: 1 } });
    ctx.mockPrisma.category.create.mockRejectedValue(new Error('disk full'));
    expect((await request.post('/api/categories', { headers: adminAuth(), data: { name: 'Q' } })).status()).toBe(500);
  });

  test('rate update/deactivate → 404 when the rate vanishes between read and write', async ({ request }) => {
    ctx.mockPrisma.rateSheet.findUnique.mockResolvedValue({ id: 1, product_id: 1, selling_price: 5, purchase_price: 4, effective_date: new Date('2026-01-01'), is_current: true });
    ctx.mockPrisma.rateSheet.update.mockRejectedValue(prismaError('P2025'));
    expect((await request.put('/api/rates/1', { headers: adminAuth(), data: { selling_price: 6 } })).status()).toBe(404);
    expect((await request.delete('/api/rates/1', { headers: adminAuth() })).status()).toBe(404);

    ctx.mockPrisma.rateSheet.update.mockRejectedValue(new Error('boom'));
    expect((await request.put('/api/rates/1', { headers: adminAuth(), data: { selling_price: 6 } })).status()).toBe(500);
  });

  test('reset-password → 404 when the user is deleted between the permission check and the update', async ({ request }) => {
    ctx.mockPrisma.user.findUnique.mockResolvedValue({ is_super_admin: false });
    ctx.mockPrisma.user.update.mockRejectedValue(prismaError('P2025'));
    expect((await request.post('/api/users/2/reset-password', { headers: adminAuth(), data: { password: 'brandnew123' } })).status()).toBe(404);

    ctx.mockPrisma.user.update.mockRejectedValue(new Error('boom'));
    expect((await request.post('/api/users/2/reset-password', { headers: adminAuth(), data: { password: 'brandnew123' } })).status()).toBe(500);
  });

  test('a regular admin must send role when registering (omitted role is refused, not defaulted)', async ({ request }) => {
    const res = await request.post('/api/auth/register', { headers: adminAuth(), data: { username: 'nobody', password: 'longenough1' } });
    expect(res.status()).toBe(403);
    // a super admin may omit it and gets the salesperson default
    ctx.mockPrisma.user.findUnique.mockResolvedValue(null);
    ctx.mockPrisma.user.create.mockResolvedValue({ id: 50, username: 'nobody', role: 'salesperson', shift_id: null });
    const ok = await request.post('/api/auth/register', { headers: { Authorization: `Bearer ${makeSuperAdminToken()}` }, data: { username: 'nobody', password: 'longenough1' } });
    expect(ok.status()).toBe(201);
  });
});
