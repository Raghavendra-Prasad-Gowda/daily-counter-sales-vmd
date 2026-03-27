/**
 * API tests for /api/products routes.
 *
 * Verifies authentication enforcement, role-based authorization, and
 * happy-path responses for all product endpoints.
 */

process.env.JWT_SECRET = 'test-secret-for-api-tests';

jest.mock('../../lib/prisma', () => ({
    product: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        aggregate: jest.fn()
    },
    rateSheet: {
        create: jest.fn(),
        updateMany: jest.fn()
    },
    $transaction: jest.fn()
}));

const request = require('supertest');
const jwt = require('jsonwebtoken');
const prisma = require('../../lib/prisma');
const app = require('../../app');

const SECRET = process.env.JWT_SECRET;

const makeAdminToken = () =>
    jwt.sign({ id: 1, role: 'admin', isSuperAdmin: false }, SECRET, { expiresIn: '1h' });

const makeSalespersonToken = () =>
    jwt.sign({ id: 2, role: 'salesperson', isSuperAdmin: false }, SECRET, { expiresIn: '1h' });

beforeEach(() => {
    jest.clearAllMocks();
});

// ─── GET /api/products ────────────────────────────────────────────────────────

describe('GET /api/products', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app).get('/api/products');
        expect(res.status).toBe(403);
    });

    test('returns 401 when token is invalid', async () => {
        const res = await request(app)
            .get('/api/products')
            .set('Authorization', 'Bearer bad.token');
        expect(res.status).toBe(401);
    });

    test('returns 200 with products for authenticated user', async () => {
        const products = [{ id: 1, name: 'Milk', is_active: true }];
        prisma.product.findMany.mockResolvedValue(products);

        const res = await request(app)
            .get('/api/products')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`);

        expect(res.status).toBe(200);
        expect(res.body).toEqual(products);
    });

    test('salesperson can access products list', async () => {
        prisma.product.findMany.mockResolvedValue([]);

        const res = await request(app)
            .get('/api/products')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`);

        expect(res.status).toBe(200);
    });
});

// ─── GET /api/products/:id ────────────────────────────────────────────────────

describe('GET /api/products/:id', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app).get('/api/products/1');
        expect(res.status).toBe(403);
    });

    test('returns 200 with product when found', async () => {
        const product = { id: 1, name: 'Milk' };
        prisma.product.findUnique.mockResolvedValue(product);

        const res = await request(app)
            .get('/api/products/1')
            .set('Authorization', `Bearer ${makeAdminToken()}`);

        expect(res.status).toBe(200);
        expect(res.body).toEqual(product);
    });

    test('returns 404 when product not found', async () => {
        prisma.product.findUnique.mockResolvedValue(null);

        const res = await request(app)
            .get('/api/products/999')
            .set('Authorization', `Bearer ${makeAdminToken()}`);

        expect(res.status).toBe(404);
    });

    test('returns 400 for non-numeric ID', async () => {
        const res = await request(app)
            .get('/api/products/abc')
            .set('Authorization', `Bearer ${makeAdminToken()}`);

        expect(res.status).toBe(400);
    });
});

// ─── POST /api/products ───────────────────────────────────────────────────────

describe('POST /api/products', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app)
            .post('/api/products')
            .send({ name: 'Paneer', unit: 'Kilograms' });
        expect(res.status).toBe(403);
    });

    test('returns 403 when salesperson tries to create a product', async () => {
        const res = await request(app)
            .post('/api/products')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`)
            .send({ name: 'Paneer', unit: 'Kilograms' });

        expect(res.status).toBe(403);
        expect(res.body.message).toMatch(/require admin/i);
    });

    test('returns 201 when admin creates a product', async () => {
        const created = { id: 7, name: 'Paneer', unit: 'Kilograms', category: null };
        prisma.product.aggregate.mockResolvedValue({ _max: { display_order: 2 } });
        prisma.$transaction.mockImplementation(async (cb) => {
            const tx = {
                product: { create: jest.fn().mockResolvedValue(created) },
                rateSheet: { create: jest.fn().mockResolvedValue({}) }
            };
            return cb(tx);
        });

        const res = await request(app)
            .post('/api/products')
            .set('Authorization', `Bearer ${makeAdminToken()}`)
            .send({ name: 'Paneer', unit: 'Kilograms' });

        expect(res.status).toBe(201);
    });

    test('returns 400 when unit is missing', async () => {
        const res = await request(app)
            .post('/api/products')
            .set('Authorization', `Bearer ${makeAdminToken()}`)
            .send({ name: 'Paneer' });

        expect(res.status).toBe(400);
    });
});

// ─── PUT /api/products/:id ────────────────────────────────────────────────────

describe('PUT /api/products/:id', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app)
            .put('/api/products/1')
            .send({ name: 'Updated' });
        expect(res.status).toBe(403);
    });

    test('returns 403 when salesperson tries to update', async () => {
        const res = await request(app)
            .put('/api/products/1')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`)
            .send({ name: 'Updated' });

        expect(res.status).toBe(403);
    });

    test('returns 200 when admin updates a product', async () => {
        const updated = { id: 1, name: 'Milk Updated', unit: 'Liters', is_active: true, category: null };
        prisma.$transaction.mockImplementation(async (cb) => {
            const tx = {
                product: { update: jest.fn().mockResolvedValue(updated) },
                rateSheet: { updateMany: jest.fn() }
            };
            return cb(tx);
        });

        const res = await request(app)
            .put('/api/products/1')
            .set('Authorization', `Bearer ${makeAdminToken()}`)
            .send({ name: 'Milk Updated' });

        expect(res.status).toBe(200);
        expect(res.body.name).toBe('Milk Updated');
    });

    test('returns 404 when product not found', async () => {
        const notFound = Object.assign(new Error('Not found'), { code: 'P2025' });
        prisma.$transaction.mockRejectedValue(notFound);

        const res = await request(app)
            .put('/api/products/999')
            .set('Authorization', `Bearer ${makeAdminToken()}`)
            .send({ name: 'X' });

        expect(res.status).toBe(404);
    });
});

// ─── DELETE /api/products/:id ─────────────────────────────────────────────────

describe('DELETE /api/products/:id', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app).delete('/api/products/1');
        expect(res.status).toBe(403);
    });

    test('returns 403 when salesperson tries to delete', async () => {
        const res = await request(app)
            .delete('/api/products/1')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`);

        expect(res.status).toBe(403);
    });

    test('returns 200 when admin archives a product', async () => {
        prisma.product.update.mockResolvedValue({ id: 1, is_active: false });
        prisma.rateSheet.updateMany.mockResolvedValue({ count: 1 });
        prisma.$transaction.mockResolvedValue([{ id: 1 }, { count: 1 }]);

        const res = await request(app)
            .delete('/api/products/1')
            .set('Authorization', `Bearer ${makeAdminToken()}`);

        expect(res.status).toBe(200);
    });
});

// ─── PATCH /api/products/reorder ──────────────────────────────────────────────

describe('PATCH /api/products/reorder', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app)
            .patch('/api/products/reorder')
            .send({ productOrders: [{ id: 1, display_order: 1 }] });
        expect(res.status).toBe(403);
    });

    test('returns 403 when salesperson tries to reorder', async () => {
        const res = await request(app)
            .patch('/api/products/reorder')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`)
            .send({ productOrders: [{ id: 1, display_order: 1 }] });

        expect(res.status).toBe(403);
    });

    test('returns 200 when admin reorders products', async () => {
        prisma.$transaction.mockResolvedValue([]);

        const res = await request(app)
            .patch('/api/products/reorder')
            .set('Authorization', `Bearer ${makeAdminToken()}`)
            .send({ productOrders: [{ id: 1, display_order: 2 }, { id: 2, display_order: 1 }] });

        expect(res.status).toBe(200);
    });
});
