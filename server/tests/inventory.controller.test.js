/**
 * Tests for inventory.controller.js — getDailyInventory, upsertInventory,
 * getAggregatedInventory.
 *
 * Prisma and ratesHelper are mocked so tests run without a database.
 */

process.env.JWT_SECRET = 'test-secret-for-unit-tests';

jest.mock('../lib/prisma', () => ({
    user: {
        findUnique: jest.fn(),
        findMany: jest.fn()
    },
    product: {
        findMany: jest.fn()
    },
    dailyInventory: {
        findMany: jest.fn(),
        groupBy: jest.fn(),
        upsert: jest.fn()
    },
    shift: {
        findMany: jest.fn(),
        findFirst: jest.fn()
    },
    shiftLock: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        upsert: jest.fn()
    },
    inventoryLock: {
        findUnique: jest.fn()
    },
    $transaction: jest.fn()
}));

jest.mock('../utils/ratesHelper', () => ({
    getRatesMapForDate: jest.fn()
}));

const prisma = require('../lib/prisma');
const { getRatesMapForDate } = require('../utils/ratesHelper');
const {
    getDailyInventory,
    upsertInventory,
    getAggregatedInventory
} = require('../controllers/inventory.controller');

const makeReq = (overrides = {}) => ({
    params: {},
    query: {},
    body: {},
    user: { id: 2, role: 'salesperson', is_super_admin: false },
    ...overrides
});

const makeRes = () => ({
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis()
});

beforeEach(() => {
    jest.clearAllMocks();
});

// ─── getDailyInventory ────────────────────────────────────────────────────────

describe('getDailyInventory', () => {
    const product = {
        id: 1, name: 'Milk', type: 'Full Cream', unit: 'Liters',
        is_active: true, display_order: 1,
        category: { name: 'Dairy', display_order: 1 }
    };
    const shift = { id: 1, name: 'Morning', display_order: 1, is_last_shift: false, login_time: '05:00' };

    test('returns inventory data for user with shift', async () => {
        prisma.user.findUnique.mockResolvedValue({ id: 2, shift });
        prisma.product.findMany.mockResolvedValue([product]);
        prisma.dailyInventory.findMany.mockResolvedValue([]);
        prisma.dailyInventory.groupBy.mockResolvedValue([
            { product_id: 1, _max: { opening_stock: '20' } }
        ]);
        getRatesMapForDate.mockResolvedValue({
            1: { id: 1, selling_price: '50', purchase_price: '30', product_id: 1 }
        });

        const req = makeReq({ params: { date: '2025-01-10' }, user: { id: 2 } });
        const res = makeRes();
        await getDailyInventory(req, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(200);
        const result = res.json.mock.calls[0][0];
        expect(Array.isArray(result)).toBe(true);
        expect(result[0].product_id).toBe(1);
        expect(result[0].opening_stock).toBe(20);
    });

    test('returns inventory for user without a shift', async () => {
        prisma.user.findUnique.mockResolvedValue({ id: 2, shift: null });
        prisma.product.findMany.mockResolvedValue([product]);
        prisma.dailyInventory.findMany.mockResolvedValue([]);
        prisma.dailyInventory.groupBy.mockResolvedValue([]);
        getRatesMapForDate.mockResolvedValue({
            1: { selling_price: '50', purchase_price: '30' }
        });

        const req = makeReq({ params: { date: '2025-01-10' }, user: { id: 2 } });
        const res = makeRes();
        await getDailyInventory(req, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(200);
    });

    test('throws 400 for invalid date format', async () => {
        const req = makeReq({ params: { date: 'not-a-date' } });
        const res = makeRes();
        const next = jest.fn();
        await getDailyInventory(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(err.message).toMatch(/invalid date/i);
        expect(prisma.user.findUnique).not.toHaveBeenCalled();
    });

    test('returns empty array when no products exist', async () => {
        prisma.user.findUnique.mockResolvedValue({ id: 2, shift });
        prisma.product.findMany.mockResolvedValue([]);
        prisma.dailyInventory.findMany.mockResolvedValue([]);
        prisma.dailyInventory.groupBy.mockResolvedValue([]);
        getRatesMapForDate.mockResolvedValue({});

        const req = makeReq({ params: { date: '2025-01-10' }, user: { id: 2 } });
        const res = makeRes();
        await getDailyInventory(req, res, jest.fn());

        expect(res.json).toHaveBeenCalledWith([]);
    });

    test('filters out products with no rate entry', async () => {
        prisma.user.findUnique.mockResolvedValue({ id: 2, shift });
        prisma.product.findMany.mockResolvedValue([
            product,
            { id: 2, name: 'Butter', unit: 'Kg', is_active: true, display_order: 2 }
        ]);
        prisma.dailyInventory.findMany.mockResolvedValue([]);
        prisma.dailyInventory.groupBy.mockResolvedValue([]);
        // Only product 1 has a rate
        getRatesMapForDate.mockResolvedValue({
            1: { selling_price: '50', purchase_price: '30' }
        });

        const req = makeReq({ params: { date: '2025-01-10' }, user: { id: 2 } });
        const res = makeRes();
        await getDailyInventory(req, res, jest.fn());

        const result = res.json.mock.calls[0][0];
        expect(result).toHaveLength(1);
        expect(result[0].product_id).toBe(1);
    });

    test('uses existing inventory data when it exists', async () => {
        const existingEntry = {
            product_id: 1, stock_5am: '15', night_stock: '3', route_return: null
        };
        prisma.user.findUnique.mockResolvedValue({ id: 2, shift });
        prisma.product.findMany.mockResolvedValue([product]);
        prisma.dailyInventory.findMany.mockResolvedValue([existingEntry]);
        prisma.dailyInventory.groupBy.mockResolvedValue([]);
        getRatesMapForDate.mockResolvedValue({
            1: { selling_price: '50', purchase_price: '30' }
        });

        const req = makeReq({ params: { date: '2025-01-10' }, user: { id: 2 } });
        const res = makeRes();
        await getDailyInventory(req, res, jest.fn());

        const result = res.json.mock.calls[0][0];
        expect(result[0].stock_received).toBe(15);
        expect(result[0].night_stock).toBe(3);
    });
});

// ─── upsertInventory ──────────────────────────────────────────────────────────

describe('upsertInventory — save draft', () => {
    const shift = { id: 1, display_order: 1, is_last_shift: false };

    beforeEach(() => {
        prisma.user.findUnique.mockResolvedValue({ id: 2, shift });
        prisma.dailyInventory.groupBy.mockResolvedValue([]);
        prisma.shiftLock.findUnique.mockResolvedValue(null); // not locked
        prisma.$transaction.mockImplementation(async (callback) => {
            const tx = {
                dailyInventory: { upsert: jest.fn().mockResolvedValue({}) },
                shiftLock: { upsert: jest.fn() }
            };
            return callback(tx);
        });
    });

    test('saves inventory items and returns saved count', async () => {
        prisma.$transaction.mockImplementation(async (callback) => {
            const tx = {
                dailyInventory: {
                    upsert: jest.fn().mockResolvedValue({ id: 1 })
                },
                shiftLock: { upsert: jest.fn() }
            };
            return callback(tx);
        });

        const req = makeReq({
            body: {
                date: '2025-01-10',
                items: [{ product_id: 1, stock_received: 20, night_stock: 5 }]
            },
            user: { id: 2, role: 'salesperson' }
        });
        const res = makeRes();
        await upsertInventory(req, res, jest.fn());

        expect(prisma.$transaction).toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(200);
        const result = res.json.mock.calls[0][0];
        expect(result.saved).toBe(1);
        expect(result.finalized).toBe(false);
    });

    test('throws 403 when the shift is locked', async () => {
        prisma.shiftLock.findUnique.mockResolvedValue({ is_locked: true });

        const req = makeReq({
            body: {
                date: '2025-01-10',
                items: [{ product_id: 1, stock_received: 20, night_stock: 5 }]
            },
            user: { id: 2, role: 'salesperson' }
        });
        const res = makeRes();
        const next = jest.fn();
        await upsertInventory(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(403);
        expect(err.message).toMatch(/locked/i);
        expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    test('throws 403 when day is locked and user has no shift', async () => {
        prisma.user.findUnique.mockResolvedValue({ id: 2, shift: null });
        prisma.inventoryLock.findUnique.mockResolvedValue({ is_locked: true });

        const req = makeReq({
            body: {
                date: '2025-01-10',
                items: [{ product_id: 1, night_stock: 5 }]
            },
            user: { id: 2, role: 'salesperson' }
        });
        const res = makeRes();
        const next = jest.fn();
        await upsertInventory(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(403);
        expect(err.message).toMatch(/locked/i);
    });

    test('returns 400 when date format is invalid', async () => {
        const req = makeReq({
            body: { date: '10-01-2025', items: [{ product_id: 1 }] },
            user: { id: 2, role: 'salesperson' }
        });
        const res = makeRes();
        const next = jest.fn();
        await upsertInventory(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    test('returns 400 when items array is empty', async () => {
        const req = makeReq({
            body: { date: '2025-01-10', items: [] },
            user: { id: 2, role: 'salesperson' }
        });
        const res = makeRes();
        const next = jest.fn();
        await upsertInventory(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    test('returns 400 when items is missing', async () => {
        const req = makeReq({
            body: { date: '2025-01-10' },
            user: { id: 2, role: 'salesperson' }
        });
        const res = makeRes();
        const next = jest.fn();
        await upsertInventory(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
    });

    test('admin bypasses shift lock check', async () => {
        prisma.shiftLock.findUnique.mockResolvedValue({ is_locked: true });
        prisma.$transaction.mockImplementation(async (callback) => {
            const tx = {
                dailyInventory: { upsert: jest.fn().mockResolvedValue({}) },
                shiftLock: { upsert: jest.fn() }
            };
            return callback(tx);
        });

        const req = makeReq({
            body: {
                date: '2025-01-10',
                items: [{ product_id: 1, stock_received: 20, night_stock: 5 }]
            },
            user: { id: 1, role: 'admin', is_super_admin: false }
        });
        const res = makeRes();
        await upsertInventory(req, res, jest.fn());

        // Admin should not be blocked by shift lock
        expect(res.status).toHaveBeenCalledWith(200);
    });
});

describe('upsertInventory — finalize=true', () => {
    const lastShift = { id: 3, display_order: 3, is_last_shift: true };

    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('locks the shift when finalize=true for non-admin', async () => {
        prisma.user.findUnique.mockResolvedValue({ id: 2, shift: lastShift });
        prisma.shiftLock.findUnique
            .mockResolvedValueOnce(null)               // call 1: current shift not locked
            .mockResolvedValueOnce({ is_locked: true }) // call 2: previous shift IS locked (allows finalization)
            .mockResolvedValue(null);                   // call 3+: computeOpeningStockMap prev shift check
        prisma.dailyInventory.groupBy.mockResolvedValue([]);

        let capturedTx = null;
        prisma.$transaction.mockImplementation(async (callback) => {
            const tx = {
                dailyInventory: { upsert: jest.fn().mockResolvedValue({}) },
                shiftLock: { upsert: jest.fn().mockResolvedValue({}) }
            };
            capturedTx = tx;
            return callback(tx);
        });

        // Mock propagateOpeningStockFromLastShift dependencies (last shift finalization)
        prisma.shift.findFirst.mockResolvedValue(lastShift);
        prisma.user.findMany.mockResolvedValue([{ id: 2 }]);
        prisma.product.findMany.mockResolvedValue([]);

        const req = makeReq({
            body: {
                date: '2025-01-10',
                finalize: true,
                items: [{ product_id: 1, stock_received: 20, night_stock: 5 }]
            },
            user: { id: 2, role: 'salesperson' }
        });
        const res = makeRes();
        await upsertInventory(req, res, jest.fn());

        expect(capturedTx.shiftLock.upsert).toHaveBeenCalledWith(
            expect.objectContaining({
                update: expect.objectContaining({ is_locked: true, locked_by: 2 })
            })
        );
        expect(res.status).toHaveBeenCalledWith(200);
        const result = res.json.mock.calls[0][0];
        expect(result.finalized).toBe(true);
    });

    test('throws 400 when previous shift is not finalized yet', async () => {
        const middayShift = { id: 2, display_order: 2, is_last_shift: false };
        prisma.user.findUnique.mockResolvedValue({ id: 2, shift: middayShift });
        prisma.shiftLock.findUnique
            .mockResolvedValueOnce(null)  // Current shift check: not locked
            .mockResolvedValueOnce(null); // Previous shift check: also not locked

        prisma.shift.findFirst.mockResolvedValue({ id: 1, display_order: 1 }); // previous shift

        const req = makeReq({
            body: {
                date: '2025-01-10',
                finalize: true,
                items: [{ product_id: 1, night_stock: 5 }]
            },
            user: { id: 2, role: 'salesperson' }
        });
        const res = makeRes();
        const next = jest.fn();
        await upsertInventory(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(err.message).toMatch(/previous shift/i);
    });
});

// ─── getAggregatedInventory ───────────────────────────────────────────────────

describe('getAggregatedInventory', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        prisma.shift.findMany.mockResolvedValue([
            { id: 1, name: 'Morning', display_order: 1, is_last_shift: false }
        ]);
        prisma.product.findMany.mockResolvedValue([]);
        prisma.shiftLock.findMany.mockResolvedValue([]);
        prisma.dailyInventory.groupBy.mockResolvedValue([]);
        prisma.user.findMany.mockResolvedValue([]);
        getRatesMapForDate.mockResolvedValue({});
    });

    test('returns 200 with aggregated data for valid date', async () => {
        const req = makeReq({
            params: { date: '2025-01-10' },
            query: {},
            user: { id: 1, role: 'admin', is_super_admin: false }
        });
        const res = makeRes();
        await getAggregatedInventory(req, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(200);
    });

    test('throws 400 for invalid date format', async () => {
        const req = makeReq({
            params: { date: 'bad-format' },
            query: {},
            user: { id: 1, role: 'admin' }
        });
        const res = makeRes();
        const next = jest.fn();
        await getAggregatedInventory(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(err.message).toMatch(/invalid date/i);
    });

    test('throws 403 when salesperson tries to view another user\'s data', async () => {
        const req = makeReq({
            params: { date: '2025-01-10' },
            query: { userId: '99' },
            user: { id: 2, role: 'salesperson', is_super_admin: false }
        });
        const res = makeRes();
        const next = jest.fn();
        await getAggregatedInventory(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(403);
        expect(err.message).toMatch(/unauthorized/i);
    });

    test('allows salesperson to view their own data via userId param', async () => {
        const req = makeReq({
            params: { date: '2025-01-10' },
            query: { userId: '2' }, // same as req.user.id
            user: { id: 2, role: 'salesperson', is_super_admin: false }
        });
        const res = makeRes();
        await getAggregatedInventory(req, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(200);
    });

    test('allows admin to view any user\'s data via userId param', async () => {
        const req = makeReq({
            params: { date: '2025-01-10' },
            query: { userId: '99' },
            user: { id: 1, role: 'admin', is_super_admin: false }
        });
        const res = makeRes();
        await getAggregatedInventory(req, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(200);
    });
});
