/**
 * Tests for propagateOpeningStock and clearNextDayOpeningStock logic.
 *
 * Prisma is mocked so these tests run without a database.
 */

// Must set JWT_SECRET before requiring anything that might transitively load index.js
process.env.JWT_SECRET = 'test-secret-for-unit-tests';

// Mock Prisma before requiring the controller
jest.mock('../lib/prisma', () => ({
    dailyInventory: {
        groupBy: jest.fn(),
        upsert: jest.fn(),
        updateMany: jest.fn()
    },
    product: {
        findMany: jest.fn()
    },
    inventoryLock: {
        upsert: jest.fn(),
        findUnique: jest.fn()
    },
    $transaction: jest.fn(async (callback) => {
        // Simulate the transaction by calling the callback with a mock tx object
        const tx = {
            dailyInventory: {
                groupBy: jest.fn(),
                upsert: jest.fn(),
                updateMany: jest.fn()
            },
            product: {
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
const { SYSTEM_USER_ID } = require('../utils/constants');

describe('propagateOpeningStock (via lockInventory)', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('propagates aggregated night_stock to next day opening_stock', async () => {
        const lockDate = new Date('2025-01-15');
        const nextDay = new Date('2025-01-16');

        // Simulate transaction callback
        prisma.$transaction.mockImplementation(async (callback) => {
            const tx = {
                dailyInventory: {
                    groupBy: jest.fn().mockResolvedValue([
                        { product_id: 1, _sum: { night_stock: '25.5' } },
                        { product_id: 2, _sum: { night_stock: '10' } }
                    ]),
                    upsert: jest.fn().mockResolvedValue({})
                },
                product: {
                    findMany: jest.fn().mockResolvedValue([
                        { id: 1, is_active: true },
                        { id: 2, is_active: true }
                    ])
                },
                inventoryLock: {
                    upsert: jest.fn().mockResolvedValue({ id: 1, date: lockDate, is_locked: true })
                }
            };
            return callback(tx);
        });

        // Trigger lockInventory via a manual call to the transaction logic
        let capturedTx = null;
        prisma.$transaction.mockImplementation(async (callback) => {
            const tx = {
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

        // Import and call lockInventory
        const { lockInventory } = require('../controllers/inventory-lock.controller');
        const req = { params: { date: '2025-01-15' }, user: { id: 5 } };
        const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

        await lockInventory(req, res, jest.fn());

        // Verify groupBy was called on the lock date excluding system user
        expect(capturedTx.dailyInventory.groupBy).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({
                    date: lockDate,
                    created_by: { not: SYSTEM_USER_ID }
                })
            })
        );

        // Verify upsert was called for both products on next day
        const upsertCalls = capturedTx.dailyInventory.upsert.mock.calls;
        expect(upsertCalls.length).toBe(2);

        const product1Call = upsertCalls.find(call => call[0].where.product_id_date_created_by.product_id === 1);
        expect(product1Call[0].create.opening_stock).toBe(25.5);
        expect(product1Call[0].create.date).toEqual(nextDay);

        const product2Call = upsertCalls.find(call => call[0].where.product_id_date_created_by.product_id === 2);
        expect(product2Call[0].create.opening_stock).toBe(0); // null sum treated as 0
    });
});

describe('unlockInventory — atomic clear', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('runs unlock upsert and clearNextDay inside same transaction', async () => {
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
        expect(capturedTx.dailyInventory.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({ created_by: SYSTEM_USER_ID }),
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
});
