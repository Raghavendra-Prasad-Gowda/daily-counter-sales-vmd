/**
 * API tests for /api/inventory/lock routes.
 *
 * GET endpoints require authentication (any role).
 * POST/DELETE endpoints require admin role.
 */

process.env.JWT_SECRET = 'test-secret-for-api-tests';

const mockTx = {
    inventoryLock: {
        upsert: jest.fn().mockResolvedValue({ id: 1, is_locked: true, locked_by: null, locked_at: new Date() })
    },
    dailyInventory: {
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        groupBy: jest.fn().mockResolvedValue([]),
        findMany: jest.fn().mockResolvedValue([]),
        upsert: jest.fn().mockResolvedValue({})
    },
    product: {
        findMany: jest.fn().mockResolvedValue([])
    },
    shift: {
        findFirst: jest.fn().mockResolvedValue(null)
    },
    user: {
        findMany: jest.fn().mockResolvedValue([])
    }
};

jest.mock('../../lib/prisma', () => ({
    inventoryLock: {
        findUnique: jest.fn(),
        create: jest.fn(),
        delete: jest.fn(),
        upsert: jest.fn()
    },
    shiftLock: {
        findMany: jest.fn(),
        create: jest.fn(),
        delete: jest.fn(),
        upsert: jest.fn()
    },
    dailyInventory: {
        findMany: jest.fn(),
        groupBy: jest.fn(),
        updateMany: jest.fn()
    },
    shift: {
        findFirst: jest.fn(),
        findMany: jest.fn()
    },
    user: {
        findMany: jest.fn()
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
    prisma.inventoryLock.findUnique.mockResolvedValue(null);
    prisma.inventoryLock.upsert.mockResolvedValue({ id: 1, is_locked: true, locked_by: null });
    prisma.shiftLock.findMany.mockResolvedValue([]);
    prisma.shiftLock.upsert.mockResolvedValue({ id: 1, is_locked: true });
    prisma.dailyInventory.findMany.mockResolvedValue([]);
    prisma.dailyInventory.groupBy.mockResolvedValue([]);
    prisma.dailyInventory.updateMany.mockResolvedValue({ count: 0 });
    prisma.shift.findFirst.mockResolvedValue(null);
    prisma.shift.findMany.mockResolvedValue([]);
    prisma.user.findMany.mockResolvedValue([]);
    // Mock $transaction to execute the callback with mockTx
    mockTx.inventoryLock.upsert.mockResolvedValue({ id: 1, is_locked: true, locked_by: null, locked_at: new Date() });
    mockTx.dailyInventory.updateMany.mockResolvedValue({ count: 0 });
    mockTx.dailyInventory.groupBy.mockResolvedValue([]);
    mockTx.dailyInventory.findMany.mockResolvedValue([]);
    mockTx.dailyInventory.upsert.mockResolvedValue({});
    mockTx.product.findMany.mockResolvedValue([]);
    mockTx.shift.findFirst.mockResolvedValue(null);
    mockTx.user.findMany.mockResolvedValue([]);
    prisma.$transaction.mockImplementation(async (cb) => cb(mockTx));
});

// ─── GET /api/inventory/lock/:date ───────────────────────────────────────────

describe('GET /api/inventory/lock/:date', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app).get('/api/inventory/lock/2025-01-01');
        expect(res.status).toBe(403);
    });

    test('returns 200 with lock status for authenticated user', async () => {
        const res = await request(app)
            .get('/api/inventory/lock/2025-01-01')
            .set('Authorization', `Bearer ${makeAdminToken()}`);

        expect(res.status).toBe(200);
        expect(res.body).toHaveProperty('is_locked');
    });

    test('salesperson can check lock status', async () => {
        const res = await request(app)
            .get('/api/inventory/lock/2025-01-01')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`);

        expect(res.status).toBe(200);
    });
});

// ─── POST /api/inventory/lock/:date ──────────────────────────────────────────

describe('POST /api/inventory/lock/:date', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app).post('/api/inventory/lock/2025-01-01');
        expect(res.status).toBe(403);
    });

    test('returns 403 when salesperson tries to lock inventory', async () => {
        const res = await request(app)
            .post('/api/inventory/lock/2025-01-01')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`);

        expect(res.status).toBe(403);
        expect(res.body.message).toMatch(/require admin/i);
    });

    test('returns 200 when admin locks inventory', async () => {
        const res = await request(app)
            .post('/api/inventory/lock/2025-01-01')
            .set('Authorization', `Bearer ${makeAdminToken()}`);

        expect(res.status).toBe(200);
    });
});

// ─── DELETE /api/inventory/lock/:date ────────────────────────────────────────

describe('DELETE /api/inventory/lock/:date', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app).delete('/api/inventory/lock/2025-01-01');
        expect(res.status).toBe(403);
    });

    test('returns 403 when salesperson tries to unlock inventory', async () => {
        const res = await request(app)
            .delete('/api/inventory/lock/2025-01-01')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`);

        expect(res.status).toBe(403);
    });

    test('returns 200 when admin unlocks inventory', async () => {
        mockTx.inventoryLock.upsert.mockResolvedValue({ id: 1, is_locked: false, locked_by: 1 });

        const res = await request(app)
            .delete('/api/inventory/lock/2025-01-01')
            .set('Authorization', `Bearer ${makeAdminToken()}`);

        expect(res.status).toBe(200);
    });
});

// ─── GET /api/inventory/lock/shift-lock/:date ─────────────────────────────────

describe('GET /api/inventory/lock/shift-lock/:date', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app).get('/api/inventory/lock/shift-lock/2025-01-01');
        expect(res.status).toBe(403);
    });

    test('returns 200 with shift lock status for authenticated user', async () => {
        prisma.shiftLock.findMany.mockResolvedValue([]);

        const res = await request(app)
            .get('/api/inventory/lock/shift-lock/2025-01-01')
            .set('Authorization', `Bearer ${makeAdminToken()}`);

        expect(res.status).toBe(200);
    });
});

// ─── POST /api/inventory/lock/shift-lock/:date/:shiftId ──────────────────────

describe('POST /api/inventory/lock/shift-lock/:date/:shiftId', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app).post('/api/inventory/lock/shift-lock/2025-01-01/1');
        expect(res.status).toBe(403);
    });

    test('returns 403 when salesperson tries to lock a shift', async () => {
        const res = await request(app)
            .post('/api/inventory/lock/shift-lock/2025-01-01/1')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`);

        expect(res.status).toBe(403);
    });

    test('returns 200 when admin locks a shift', async () => {
        prisma.shiftLock.create.mockResolvedValue({ id: 1 });

        const res = await request(app)
            .post('/api/inventory/lock/shift-lock/2025-01-01/1')
            .set('Authorization', `Bearer ${makeAdminToken()}`);

        expect(res.status).toBe(200);
    });
});

// ─── DELETE /api/inventory/lock/shift-lock/:date/:shiftId ────────────────────

describe('DELETE /api/inventory/lock/shift-lock/:date/:shiftId', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app).delete('/api/inventory/lock/shift-lock/2025-01-01/1');
        expect(res.status).toBe(403);
    });

    test('returns 403 when salesperson tries to unlock a shift', async () => {
        const res = await request(app)
            .delete('/api/inventory/lock/shift-lock/2025-01-01/1')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`);

        expect(res.status).toBe(403);
    });

    test('returns 200 when admin unlocks a shift', async () => {
        prisma.shiftLock.findMany.mockResolvedValue([{ id: 1 }]);
        prisma.shiftLock.delete.mockResolvedValue({ id: 1 });

        const res = await request(app)
            .delete('/api/inventory/lock/shift-lock/2025-01-01/1')
            .set('Authorization', `Bearer ${makeAdminToken()}`);

        expect(res.status).toBe(200);
    });
});
