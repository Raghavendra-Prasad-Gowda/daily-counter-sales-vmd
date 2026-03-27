/**
 * API tests for /api/reports routes.
 */

process.env.JWT_SECRET = 'test-secret-for-api-tests';

jest.mock('../../lib/prisma', () => ({
    dailyInventory: {
        findMany: jest.fn()
    },
    rateSheet: {
        findMany: jest.fn()
    },
    shift: {
        findFirst: jest.fn()
    },
    user: {
        findMany: jest.fn()
    }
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
    prisma.shift.findFirst.mockResolvedValue(null);
    prisma.user.findMany.mockResolvedValue([]);
    prisma.dailyInventory.findMany.mockResolvedValue([]);
    prisma.rateSheet.findMany.mockResolvedValue([]);
});

// ─── GET /api/reports/daily/:date ─────────────────────────────────────────────

describe('GET /api/reports/daily/:date', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app).get('/api/reports/daily/2025-01-01');
        expect(res.status).toBe(403);
    });

    test('returns 200 for authenticated admin', async () => {
        const res = await request(app)
            .get('/api/reports/daily/2025-01-01')
            .set('Authorization', `Bearer ${makeAdminToken()}`);

        expect(res.status).toBe(200);
    });

    test('salesperson can access daily report', async () => {
        const res = await request(app)
            .get('/api/reports/daily/2025-01-01')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`);

        expect(res.status).toBe(200);
    });

    test('returns 400 for invalid date format', async () => {
        const res = await request(app)
            .get('/api/reports/daily/not-a-date')
            .set('Authorization', `Bearer ${makeAdminToken()}`);

        expect(res.status).toBe(400);
    });
});

// ─── GET /api/reports/daily/:fromDate/:toDate ─────────────────────────────────

describe('GET /api/reports/daily/:fromDate/:toDate', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app).get('/api/reports/daily/2025-01-01/2025-01-07');
        expect(res.status).toBe(403);
    });

    test('returns 200 for admin with valid date range', async () => {
        const res = await request(app)
            .get('/api/reports/daily/2025-01-01/2025-01-07')
            .set('Authorization', `Bearer ${makeAdminToken()}`);

        expect(res.status).toBe(200);
    });

    test('returns 400 for invalid fromDate format', async () => {
        const res = await request(app)
            .get('/api/reports/daily/bad-date/2025-01-07')
            .set('Authorization', `Bearer ${makeAdminToken()}`);

        expect(res.status).toBe(400);
    });

    test('returns 400 for invalid toDate format', async () => {
        const res = await request(app)
            .get('/api/reports/daily/2025-01-01/bad-date')
            .set('Authorization', `Bearer ${makeAdminToken()}`);

        expect(res.status).toBe(400);
    });
});

// ─── GET /api/reports/salespersons/:fromDate/:toDate ──────────────────────────

describe('GET /api/reports/salespersons/:fromDate/:toDate', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app).get('/api/reports/salespersons/2025-01-01/2025-01-31');
        expect(res.status).toBe(403);
    });

    test('returns 200 for authenticated admin', async () => {
        const res = await request(app)
            .get('/api/reports/salespersons/2025-01-01/2025-01-31')
            .set('Authorization', `Bearer ${makeAdminToken()}`);

        expect(res.status).toBe(200);
    });

    test('salesperson can access salesperson report', async () => {
        const res = await request(app)
            .get('/api/reports/salespersons/2025-01-01/2025-01-31')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`);

        expect(res.status).toBe(200);
    });
});
