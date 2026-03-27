/**
 * API tests for /api/categories routes.
 */

process.env.JWT_SECRET = 'test-secret-for-api-tests';

const mockCategoryTx = {
    category: {
        update: jest.fn().mockResolvedValue({ id: 1, name: 'Updated', is_active: true })
    },
    product: {
        findMany: jest.fn().mockResolvedValue([]),
        updateMany: jest.fn().mockResolvedValue({ count: 0 })
    },
    rateSheet: {
        updateMany: jest.fn().mockResolvedValue({ count: 0 })
    }
};

jest.mock('../../lib/prisma', () => ({
    category: {
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        aggregate: jest.fn()
    },
    product: {
        findMany: jest.fn()
    },
    rateSheet: {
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
    mockCategoryTx.category.update.mockResolvedValue({ id: 1, name: 'Updated', is_active: true });
    mockCategoryTx.product.findMany.mockResolvedValue([]);
    mockCategoryTx.product.updateMany.mockResolvedValue({ count: 0 });
    mockCategoryTx.rateSheet.updateMany.mockResolvedValue({ count: 0 });
    prisma.$transaction.mockImplementation(async (cbOrArray) => {
        if (typeof cbOrArray === 'function') return cbOrArray(mockCategoryTx);
        return Promise.all(cbOrArray);
    });
});

// ─── GET /api/categories ──────────────────────────────────────────────────────

describe('GET /api/categories', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app).get('/api/categories');
        expect(res.status).toBe(403);
    });

    test('returns 200 with categories for authenticated user', async () => {
        const categories = [{ id: 1, name: 'Dairy', is_active: true }];
        prisma.category.findMany.mockResolvedValue(categories);

        const res = await request(app)
            .get('/api/categories')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`);

        expect(res.status).toBe(200);
        expect(res.body).toEqual(categories);
    });

    test('salesperson can access categories', async () => {
        prisma.category.findMany.mockResolvedValue([]);

        const res = await request(app)
            .get('/api/categories')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`);

        expect(res.status).toBe(200);
    });
});

// ─── POST /api/categories ─────────────────────────────────────────────────────

describe('POST /api/categories', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app)
            .post('/api/categories')
            .send({ name: 'Snacks' });
        expect(res.status).toBe(403);
    });

    test('returns 403 when salesperson tries to create a category', async () => {
        const res = await request(app)
            .post('/api/categories')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`)
            .send({ name: 'Snacks' });

        expect(res.status).toBe(403);
        expect(res.body.message).toMatch(/require admin/i);
    });

    test('returns 201 when admin creates a category', async () => {
        const created = { id: 3, name: 'Snacks', is_active: true };
        prisma.category.aggregate.mockResolvedValue({ _max: { display_order: 2 } });
        prisma.category.create.mockResolvedValue(created);

        const res = await request(app)
            .post('/api/categories')
            .set('Authorization', `Bearer ${makeAdminToken()}`)
            .send({ name: 'Snacks' });

        expect(res.status).toBe(201);
        expect(res.body.name).toBe('Snacks');
    });

    test('returns 400 when name is missing', async () => {
        const res = await request(app)
            .post('/api/categories')
            .set('Authorization', `Bearer ${makeAdminToken()}`)
            .send({});

        expect(res.status).toBe(400);
    });
});

// ─── PUT /api/categories/:id ──────────────────────────────────────────────────

describe('PUT /api/categories/:id', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app)
            .put('/api/categories/1')
            .send({ name: 'Updated' });
        expect(res.status).toBe(403);
    });

    test('returns 403 when salesperson tries to update', async () => {
        const res = await request(app)
            .put('/api/categories/1')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`)
            .send({ name: 'Updated' });

        expect(res.status).toBe(403);
    });

    test('returns 200 when admin updates a category', async () => {
        const updated = { id: 1, name: 'Updated Dairy', is_active: true };
        mockCategoryTx.category.update.mockResolvedValue(updated);

        const res = await request(app)
            .put('/api/categories/1')
            .set('Authorization', `Bearer ${makeAdminToken()}`)
            .send({ name: 'Updated Dairy' });

        expect(res.status).toBe(200);
        expect(res.body.name).toBe('Updated Dairy');
    });
});

// ─── DELETE /api/categories/:id ───────────────────────────────────────────────

describe('DELETE /api/categories/:id', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app).delete('/api/categories/1');
        expect(res.status).toBe(403);
    });

    test('returns 403 when salesperson tries to delete', async () => {
        const res = await request(app)
            .delete('/api/categories/1')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`);

        expect(res.status).toBe(403);
    });

    test('returns 200 when admin deletes a category', async () => {
        const updated = { id: 1, name: 'Dairy', is_active: false };
        mockCategoryTx.category.update.mockResolvedValue(updated);

        const res = await request(app)
            .delete('/api/categories/1')
            .set('Authorization', `Bearer ${makeAdminToken()}`);

        expect(res.status).toBe(200);
    });
});

// ─── PATCH /api/categories/reorder ───────────────────────────────────────────

describe('PATCH /api/categories/reorder', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app)
            .patch('/api/categories/reorder')
            .send({ categoryOrders: [{ id: 1, display_order: 1 }] });
        expect(res.status).toBe(403);
    });

    test('returns 403 when salesperson tries to reorder', async () => {
        const res = await request(app)
            .patch('/api/categories/reorder')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`)
            .send({ categoryOrders: [{ id: 1, display_order: 1 }] });

        expect(res.status).toBe(403);
    });

    test('returns 200 when admin reorders categories', async () => {
        prisma.$transaction.mockResolvedValue([]);

        const res = await request(app)
            .patch('/api/categories/reorder')
            .set('Authorization', `Bearer ${makeAdminToken()}`)
            .send({ categoryOrders: [{ id: 1, display_order: 2 }, { id: 2, display_order: 1 }] });

        expect(res.status).toBe(200);
    });
});
