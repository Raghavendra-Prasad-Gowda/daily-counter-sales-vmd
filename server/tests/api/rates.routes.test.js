/**
 * API tests for /api/rates routes.
 */

process.env.JWT_SECRET = 'test-secret-for-api-tests';

jest.mock('../../lib/prisma', () => ({
    rateSheet: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn()
    },
    product: {
        findUnique: jest.fn()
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
    prisma.product.findUnique.mockResolvedValue({ id: 1, name: 'Milk', is_active: true });
});

// ─── GET /api/rates ───────────────────────────────────────────────────────────

describe('GET /api/rates', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app).get('/api/rates');
        expect(res.status).toBe(403);
    });

    test('returns 200 with rates for authenticated user', async () => {
        const rates = [{ id: 1, rate: 50, is_current: true }];
        prisma.rateSheet.findMany.mockResolvedValue(rates);

        const res = await request(app)
            .get('/api/rates')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`);

        expect(res.status).toBe(200);
    });

    test('salesperson can access rates', async () => {
        prisma.rateSheet.findMany.mockResolvedValue([]);

        const res = await request(app)
            .get('/api/rates')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`);

        expect(res.status).toBe(200);
    });
});

// ─── POST /api/rates ──────────────────────────────────────────────────────────

describe('POST /api/rates', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app)
            .post('/api/rates')
            .send({ product_id: 1, rate: 50, effective_date: '2025-01-01' });
        expect(res.status).toBe(403);
    });

    test('returns 403 when salesperson tries to create a rate', async () => {
        const res = await request(app)
            .post('/api/rates')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`)
            .send({ product_id: 1, rate: 50, effective_date: '2025-01-01' });

        expect(res.status).toBe(403);
        expect(res.body.message).toMatch(/require admin/i);
    });

    test('returns 201 when admin creates a rate', async () => {
        const created = { id: 1, product_id: 1, purchase_price: 40, selling_price: 50, is_current: true };
        prisma.$transaction.mockImplementation(async (cb) => {
            const tx = {
                rateSheet: {
                    updateMany: jest.fn().mockResolvedValue({ count: 0 }),
                    create: jest.fn().mockResolvedValue(created)
                }
            };
            return cb(tx);
        });

        const futureDate = '2099-01-01';
        const res = await request(app)
            .post('/api/rates')
            .set('Authorization', `Bearer ${makeAdminToken()}`)
            .send({ product_id: 1, purchase_price: 40, selling_price: 50, effective_date: futureDate });

        expect(res.status).toBe(201);
    });

    test('returns 400 when required fields are missing', async () => {
        const res = await request(app)
            .post('/api/rates')
            .set('Authorization', `Bearer ${makeAdminToken()}`)
            .send({ product_id: 1 });

        expect(res.status).toBe(400);
    });
});

// ─── PUT /api/rates/:id ───────────────────────────────────────────────────────

describe('PUT /api/rates/:id', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app)
            .put('/api/rates/1')
            .send({ rate: 60 });
        expect(res.status).toBe(403);
    });

    test('returns 403 when salesperson tries to update', async () => {
        const res = await request(app)
            .put('/api/rates/1')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`)
            .send({ rate: 60 });

        expect(res.status).toBe(403);
    });

    test('returns 200 when admin updates a rate', async () => {
        const existing = {
            id: 1,
            product_id: 1,
            purchase_price: 40,
            selling_price: 50,
            effective_date: new Date('2025-01-01'),
            is_current: true
        };
        const updated = { ...existing, selling_price: 60 };
        prisma.rateSheet.findUnique.mockResolvedValue(existing);
        prisma.rateSheet.update.mockResolvedValue(updated);

        const res = await request(app)
            .put('/api/rates/1')
            .set('Authorization', `Bearer ${makeAdminToken()}`)
            .send({ selling_price: 60 });

        expect(res.status).toBe(200);
    });
});

// ─── DELETE /api/rates/:id ────────────────────────────────────────────────────

describe('DELETE /api/rates/:id', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app).delete('/api/rates/1');
        expect(res.status).toBe(403);
    });

    test('returns 403 when salesperson tries to deactivate a rate', async () => {
        const res = await request(app)
            .delete('/api/rates/1')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`);

        expect(res.status).toBe(403);
    });

    test('returns 200 when admin deactivates a rate', async () => {
        prisma.rateSheet.update.mockResolvedValue({ id: 1, is_current: false });

        const res = await request(app)
            .delete('/api/rates/1')
            .set('Authorization', `Bearer ${makeAdminToken()}`);

        expect(res.status).toBe(200);
    });
});
