/**
 * Tests for inventory-lock.controller.js — lockInventory, unlockInventory, getLockStatus.
 *
 * Prisma is mocked so these tests run without a database.
 */

process.env.JWT_SECRET = 'test-secret-for-unit-tests';

jest.mock('../lib/prisma', () => ({
    dailyInventory: {
        groupBy: jest.fn(),
        upsert: jest.fn(),
        updateMany: jest.fn()
    },
    product: {
        findMany: jest.fn()
    },
    shift: {
        findFirst: jest.fn(),
        findMany: jest.fn()
    },
    user: {
        findMany: jest.fn()
    },
    inventoryLock: {
        upsert: jest.fn(),
        findUnique: jest.fn()
    },
    shiftLock: {
        findMany: jest.fn()
    },
    $transaction: jest.fn(async (callback) => {
        const tx = {
            dailyInventory: {
                groupBy: jest.fn(),
                upsert: jest.fn(),
                updateMany: jest.fn()
            },
            product: {
                findMany: jest.fn()
            },
            shift: {
                findFirst: jest.fn()
            },
            user: {
                findMany: jest.fn()
            },
            inventoryLock: {
                upsert: jest.fn()
            }
        };
        return callback(tx);
    })
}));

const prisma = require('../lib/prisma');

// ─── lockInventory ────────────────────────────────────────────────────────────

describe('lockInventory — propagates opening stock to next day', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('propagates last-shift users night_stock to next day opening_stock', async () => {
        let capturedTx = null;

        prisma.$transaction.mockImplementation(async (callback) => {
            const tx = {
                shift: {
                    findFirst: jest.fn().mockResolvedValue({ id: 3, is_last_shift: true })
                },
                user: {
                    findMany: jest.fn().mockResolvedValue([{ id: 10 }, { id: 11 }])
                },
                dailyInventory: {
                    groupBy: jest.fn().mockResolvedValue([
                        { product_id: 1, _sum: { night_stock: '25.5' } },
                        { product_id: 2, _sum: { night_stock: null } }
                    ]),
                    upsert: jest.fn().mockResolvedValue({})
                },
                product: {
                    findMany: jest.fn().mockResolvedValue([
                        { id: 1 },
                        { id: 2 }
                    ])
                },
                inventoryLock: {
                    upsert: jest.fn().mockResolvedValue({ is_locked: true })
                }
            };
            capturedTx = tx;
            return callback(tx);
        });

        const { lockInventory } = require('../controllers/inventory-lock.controller');
        const req = { params: { date: '2025-01-15' }, user: { id: 5 } };
        const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

        await lockInventory(req, res, jest.fn());

        // Lock upsert should have been called with is_locked: true
        const lockCall = capturedTx.inventoryLock.upsert.mock.calls[0][0];
        expect(lockCall.update.is_locked).toBe(true);
        expect(lockCall.update.locked_by).toBe(5);

        // groupBy should filter to last-shift users
        const groupByCall = capturedTx.dailyInventory.groupBy.mock.calls[0][0];
        expect(groupByCall.where.is_system_row).toBe(false);

        // upsert should be called for both products on the next day
        const upsertCalls = capturedTx.dailyInventory.upsert.mock.calls;
        expect(upsertCalls.length).toBe(2);

        const product1Call = upsertCalls.find(call =>
            call[0].where.product_id_date_created_by_is_system_row.product_id === 1
        );
        expect(product1Call[0].create.opening_stock).toBe(25.5);
        expect(product1Call[0].create.date).toEqual(new Date('2025-01-16'));

        const product2Call = upsertCalls.find(call =>
            call[0].where.product_id_date_created_by_is_system_row.product_id === 2
        );
        expect(product2Call[0].create.opening_stock).toBe(0); // null sum treated as 0
    });

    test('sets locked_by to calling user id', async () => {
        let capturedTx = null;

        prisma.$transaction.mockImplementation(async (callback) => {
            const tx = {
                shift: { findFirst: jest.fn().mockResolvedValue(null) },
                user: { findMany: jest.fn().mockResolvedValue([]) },
                dailyInventory: {
                    groupBy: jest.fn().mockResolvedValue([]),
                    upsert: jest.fn().mockResolvedValue({})
                },
                product: { findMany: jest.fn().mockResolvedValue([]) },
                inventoryLock: {
                    upsert: jest.fn().mockResolvedValue({ is_locked: true })
                }
            };
            capturedTx = tx;
            return callback(tx);
        });

        const { lockInventory } = require('../controllers/inventory-lock.controller');
        const req = { params: { date: '2025-02-01' }, user: { id: 42 } };
        const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

        await lockInventory(req, res, jest.fn());

        const lockUpsertArg = capturedTx.inventoryLock.upsert.mock.calls[0][0];
        expect(lockUpsertArg.update.locked_by).toBe(42);
        expect(lockUpsertArg.update.is_locked).toBe(true);
        expect(res.status).toHaveBeenCalledWith(200);
    });

    test('returns 200 with lock record', async () => {
        const mockLock = { id: 1, date: new Date('2025-01-15'), is_locked: true, locked_by: 5 };

        prisma.$transaction.mockImplementation(async (callback) => {
            const tx = {
                shift: { findFirst: jest.fn().mockResolvedValue(null) },
                user: { findMany: jest.fn().mockResolvedValue([]) },
                dailyInventory: {
                    groupBy: jest.fn().mockResolvedValue([]),
                    upsert: jest.fn().mockResolvedValue({})
                },
                product: { findMany: jest.fn().mockResolvedValue([]) },
                inventoryLock: { upsert: jest.fn().mockResolvedValue(mockLock) }
            };
            return callback(tx);
        });

        const { lockInventory } = require('../controllers/inventory-lock.controller');
        const req = { params: { date: '2025-01-15' }, user: { id: 5 } };
        const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

        await lockInventory(req, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith(mockLock);
    });
});

// ─── unlockInventory ──────────────────────────────────────────────────────────

describe('unlockInventory — atomic clear', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('runs unlock upsert and clears next day system rows inside same transaction', async () => {
        let capturedTx = null;

        prisma.$transaction.mockImplementation(async (callback) => {
            const tx = {
                inventoryLock: {
                    upsert: jest.fn().mockResolvedValue({ id: 1, is_locked: false })
                },
                dailyInventory: {
                    updateMany: jest.fn().mockResolvedValue({ count: 3 })
                }
            };
            capturedTx = tx;
            return callback(tx);
        });

        const { unlockInventory } = require('../controllers/inventory-lock.controller');
        const req = { params: { date: '2025-01-15' }, user: { id: 5 } };
        const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

        await unlockInventory(req, res, jest.fn());

        // Both operations must have run on the same tx object
        expect(capturedTx.inventoryLock.upsert).toHaveBeenCalled();

        // clearNextDayOpeningStock now filters by is_system_row: true
        expect(capturedTx.dailyInventory.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({ is_system_row: true }),
                data: { opening_stock: null }
            })
        );
    });

    test('unlock upsert sets is_locked to false with correct user', async () => {
        let capturedTx = null;

        prisma.$transaction.mockImplementation(async (callback) => {
            const tx = {
                inventoryLock: {
                    upsert: jest.fn().mockResolvedValue({ is_locked: false })
                },
                dailyInventory: {
                    updateMany: jest.fn().mockResolvedValue({})
                }
            };
            capturedTx = tx;
            return callback(tx);
        });

        const { unlockInventory } = require('../controllers/inventory-lock.controller');
        const req = { params: { date: '2025-01-20' }, user: { id: 7 } };
        const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

        await unlockInventory(req, res, jest.fn());

        const upsertCall = capturedTx.inventoryLock.upsert.mock.calls[0][0];
        expect(upsertCall.update.is_locked).toBe(false);
        expect(upsertCall.update.locked_by).toBe(7);
        expect(upsertCall.update.locked_at).toBeNull();
    });

    test('clears the correct next day (lockDate + 1)', async () => {
        let capturedTx = null;

        prisma.$transaction.mockImplementation(async (callback) => {
            const tx = {
                inventoryLock: {
                    upsert: jest.fn().mockResolvedValue({ is_locked: false })
                },
                dailyInventory: {
                    updateMany: jest.fn().mockResolvedValue({})
                }
            };
            capturedTx = tx;
            return callback(tx);
        });

        const { unlockInventory } = require('../controllers/inventory-lock.controller');
        const req = { params: { date: '2025-03-10' }, user: { id: 1 } };
        const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

        await unlockInventory(req, res, jest.fn());

        const updateManyCall = capturedTx.dailyInventory.updateMany.mock.calls[0][0];
        const expectedNextDay = new Date('2025-03-11');
        expect(updateManyCall.where.date).toEqual(expectedNextDay);
    });

    test('returns 200 with updated lock record', async () => {
        const mockLock = { id: 2, is_locked: false, locked_by: 5, locked_at: null };

        prisma.$transaction.mockImplementation(async (callback) => {
            const tx = {
                inventoryLock: { upsert: jest.fn().mockResolvedValue(mockLock) },
                dailyInventory: { updateMany: jest.fn().mockResolvedValue({}) }
            };
            return callback(tx);
        });

        const { unlockInventory } = require('../controllers/inventory-lock.controller');
        const req = { params: { date: '2025-01-15' }, user: { id: 5 } };
        const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

        await unlockInventory(req, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith(mockLock);
    });
});

// ─── getLockStatus ────────────────────────────────────────────────────────────

describe('getLockStatus — returns lock state', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('returns is_locked false and can_edit true when no lock exists for today', async () => {
        prisma.inventoryLock.findUnique.mockResolvedValue(null);

        const { getLockStatus } = require('../controllers/inventory-lock.controller');
        // Use a future date to guarantee isBeforeToday=false and skip auto-lock logic
        const req = { params: { date: '2099-12-31' }, user: { id: 1 } };
        const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

        await getLockStatus(req, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(200);
        const result = res.json.mock.calls[0][0];
        expect(result.can_edit).toBe(true);
    });

    test('returns is_locked true and can_edit false when locked', async () => {
        prisma.inventoryLock.findUnique.mockResolvedValue({
            is_locked: true,
            locked_by: 5,
            locked_at: new Date()
        });

        const { getLockStatus } = require('../controllers/inventory-lock.controller');
        const req = { params: { date: '2099-12-31' }, user: { id: 1 } };
        const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

        await getLockStatus(req, res, jest.fn());

        const result = res.json.mock.calls[0][0];
        expect(result.is_locked).toBe(true);
        expect(result.can_edit).toBe(false);
    });
});
