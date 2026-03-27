/**
 * API tests for /api/inventory routes.
 * All endpoints require authentication (verifyToken only, no admin restriction).
 */

process.env.JWT_SECRET = 'test-secret-for-api-tests';

jest.mock('../../lib/prisma', () => ({
    dailyInventory: {
        findMany: jest.fn(),
        groupBy: jest.fn(),
        upsert: jest.fn()
    },
    rateSheet: {
        findMany: jest.fn()
    },
    product: {
        findMany: jest.fn()
    },
    shift: {
        findMany: jest.fn(),
        findFirst: jest.fn()
    },
    shiftLock: {
        findUnique: jest.fn(),
        findMany: jest.fn()
    },
    user: {
        findUnique: jest.fn(),
        findMany: jest.fn()
    },
    inventoryLock: {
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
    prisma.rateSheet.findMany.mockResolvedValue([]);
    prisma.shift.findMany.mockResolvedValue([]);
    prisma.shift.findFirst.mockResolvedValue(null);
    prisma.user.findUnique.mockResolvedValue({ id: 1, shift: null });
    prisma.user.findMany.mockResolvedValue([]);
    prisma.product.findMany.mockResolvedValue([]);
    prisma.dailyInventory.findMany.mockResolvedValue([]);
    prisma.dailyInventory.groupBy.mockResolvedValue([]);
    prisma.shiftLock.findUnique.mockResolvedValue(null);
    prisma.shiftLock.findMany.mockResolvedValue([]);
    prisma.inventoryLock.findUnique.mockResolvedValue(null);
    prisma.$transaction.mockResolvedValue([]);
});

// ─── GET /api/inventory/daily/:date ──────────────────────────────────────────

describe('GET /api/inventory/daily/:date', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app).get('/api/inventory/daily/2025-01-01');
        expect(res.status).toBe(403);
    });

    test('returns 200 for authenticated admin', async () => {
        const res = await request(app)
            .get('/api/inventory/daily/2025-01-01')
            .set('Authorization', `Bearer ${makeAdminToken()}`);

        expect(res.status).toBe(200);
    });

    test('salesperson can access daily inventory', async () => {
        const res = await request(app)
            .get('/api/inventory/daily/2025-01-01')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`);

        expect(res.status).toBe(200);
    });
});

// ─── GET /api/inventory/daily/:date/aggregate ─────────────────────────────────

describe('GET /api/inventory/daily/:date/aggregate', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app).get('/api/inventory/daily/2025-01-01/aggregate');
        expect(res.status).toBe(403);
    });

    test('returns 200 for authenticated user', async () => {
        const res = await request(app)
            .get('/api/inventory/daily/2025-01-01/aggregate')
            .set('Authorization', `Bearer ${makeAdminToken()}`);

        expect(res.status).toBe(200);
    });
});

// ─── GET /api/inventory/daily/:date/shifts-summary ────────────────────────────

describe('GET /api/inventory/daily/:date/shifts-summary', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app).get('/api/inventory/daily/2025-01-01/shifts-summary');
        expect(res.status).toBe(403);
    });

    test('returns 200 for authenticated user', async () => {
        const res = await request(app)
            .get('/api/inventory/daily/2025-01-01/shifts-summary')
            .set('Authorization', `Bearer ${makeAdminToken()}`);

        expect(res.status).toBe(200);
    });
});

// ─── GET /api/inventory/range/aggregate ───────────────────────────────────────

describe('GET /api/inventory/range/aggregate', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app)
            .get('/api/inventory/range/aggregate')
            .query({ from: '2025-01-01', to: '2025-01-31' });
        expect(res.status).toBe(403);
    });

    test('returns 200 for authenticated user with valid date range', async () => {
        const res = await request(app)
            .get('/api/inventory/range/aggregate')
            .query({ startDate: '2025-01-01', endDate: '2025-01-31' })
            .set('Authorization', `Bearer ${makeAdminToken()}`);

        expect(res.status).toBe(200);
    });
});

// ─── POST /api/inventory/daily ────────────────────────────────────────────────

describe('POST /api/inventory/daily', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app)
            .post('/api/inventory/daily')
            .send({ date: '2025-01-01', items: [] });
        expect(res.status).toBe(403);
    });

    test('returns 400 when date is missing', async () => {
        const res = await request(app)
            .post('/api/inventory/daily')
            .set('Authorization', `Bearer ${makeAdminToken()}`)
            .send({ items: [] });

        expect(res.status).toBe(400);
    });

    test('salesperson can upsert inventory', async () => {
        prisma.inventoryLock.findUnique.mockResolvedValue(null);
        prisma.$transaction.mockResolvedValue([]);

        const res = await request(app)
            .post('/api/inventory/daily')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`)
            .send({ date: '2025-01-01', items: [], shift_id: 1 });

        // Should not be 403 (all authenticated users can save inventory)
        expect(res.status).not.toBe(403);
    });
});
