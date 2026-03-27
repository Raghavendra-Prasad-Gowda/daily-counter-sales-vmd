/**
 * Tests for rates.controller.js — getRates, createRate, updateRate, deactivateRate.
 *
 * Prisma is mocked so tests run without a database.
 */

process.env.JWT_SECRET = 'test-secret-for-unit-tests';

jest.mock('../lib/prisma', () => ({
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

const prisma = require('../lib/prisma');
const { getRates, createRate, updateRate, deactivateRate } = require('../controllers/rates.controller');

const makeReq = (overrides = {}) => ({
    query: {},
    params: {},
    body: {},
    user: { id: 1, role: 'admin', is_super_admin: false },
    ...overrides
});

const makeRes = () => ({
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis()
});

beforeEach(() => {
    jest.clearAllMocks();
});

// ─── getRates ─────────────────────────────────────────────────────────────────

describe('getRates — current rates (no date query)', () => {
    const baseRate = {
        id: 1,
        product_id: 1,
        selling_price: '50.00',
        purchase_price: '30.00',
        is_current: true,
        product: { id: 1, name: 'Milk', category: { name: 'Dairy' } }
    };

    test('admin sees purchase_price and profit in response', async () => {
        prisma.rateSheet.findMany.mockResolvedValue([baseRate]);

        const req = makeReq({ user: { id: 1, role: 'admin', is_super_admin: false } });
        const res = makeRes();
        await getRates(req, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(200);
        const rates = res.json.mock.calls[0][0];
        expect(rates[0].profit).toBeDefined();
        expect(rates[0].purchase_price).toBeDefined();
    });

    test('salesperson does not see purchase_price', async () => {
        prisma.rateSheet.findMany.mockResolvedValue([baseRate]);

        const req = makeReq({ user: { id: 2, role: 'salesperson', is_super_admin: false } });
        const res = makeRes();
        await getRates(req, res, jest.fn());

        const rates = res.json.mock.calls[0][0];
        expect(rates[0].purchase_price).toBeUndefined();
    });

    test('fetches only is_current=true rates by default', async () => {
        prisma.rateSheet.findMany.mockResolvedValue([]);

        const req = makeReq({ query: {} });
        const res = makeRes();
        await getRates(req, res, jest.fn());

        expect(prisma.rateSheet.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ where: { is_current: true } })
        );
    });

    test('returns empty array when no current rates exist', async () => {
        prisma.rateSheet.findMany.mockResolvedValue([]);

        const req = makeReq();
        const res = makeRes();
        await getRates(req, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith([]);
    });
});

describe('getRates — with date query', () => {
    test('returns deduplicated rates effective on given date', async () => {
        const rates = [
            {
                id: 2, product_id: 1, selling_price: '55.00', purchase_price: '35.00',
                is_current: true, effective_date: new Date('2025-01-10'),
                product: { id: 1, name: 'Milk', category: null }
            },
            {
                id: 1, product_id: 1, selling_price: '50.00', purchase_price: '30.00',
                is_current: false, effective_date: new Date('2025-01-01'),
                product: { id: 1, name: 'Milk', category: null }
            }
        ];
        prisma.rateSheet.findMany.mockResolvedValue(rates);

        const req = makeReq({ query: { date: '2025-01-15' } });
        const res = makeRes();
        await getRates(req, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(200);
        const result = res.json.mock.calls[0][0];
        // Should deduplicate — only one rate per product (most recent)
        expect(result.length).toBe(1);
        expect(result[0].id).toBe(2);
    });

    test('returns 200 with empty array when no rates exist for date', async () => {
        prisma.rateSheet.findMany.mockResolvedValue([]);

        const req = makeReq({ query: { date: '2025-06-01' } });
        const res = makeRes();
        await getRates(req, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith([]);
    });
});

// ─── createRate ───────────────────────────────────────────────────────────────

describe('createRate', () => {
    test('creates a new rate and deactivates old ones atomically', async () => {
        prisma.product.findUnique.mockResolvedValue({ id: 1, name: 'Milk' });
        const newRate = { id: 10, product_id: 1, selling_price: '60.00', is_current: true };

        prisma.$transaction.mockImplementation(async (callback) => {
            const tx = {
                rateSheet: {
                    updateMany: jest.fn().mockResolvedValue({ count: 1 }),
                    create: jest.fn().mockResolvedValue(newRate)
                }
            };
            return callback(tx);
        });

        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        const tomorrowStr = tomorrow.toISOString().split('T')[0];

        const req = makeReq({
            body: {
                product_id: 1,
                purchase_price: 40,
                selling_price: 60,
                effective_date: tomorrowStr
            },
            user: { id: 1, role: 'admin', is_super_admin: false }
        });
        const res = makeRes();
        await createRate(req, res, jest.fn());

        expect(prisma.$transaction).toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(201);
        expect(res.json).toHaveBeenCalledWith(newRate);
    });

    test('throws 404 when product does not exist', async () => {
        prisma.product.findUnique.mockResolvedValue(null);

        const req = makeReq({
            body: {
                product_id: 999,
                purchase_price: 40,
                selling_price: 60,
                effective_date: '2025-12-01'
            }
        });
        const res = makeRes();
        const next = jest.fn();
        await createRate(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(404);
        expect(err.message).toMatch(/not found/i);
        expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    test('throws 403 when non-super-admin tries to backdate a rate', async () => {
        prisma.product.findUnique.mockResolvedValue({ id: 1 });

        const req = makeReq({
            body: {
                product_id: 1,
                purchase_price: 40,
                selling_price: 60,
                effective_date: '2020-01-01' // past date
            },
            user: { id: 1, role: 'admin', is_super_admin: false }
        });
        const res = makeRes();
        const next = jest.fn();
        await createRate(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(403);
        expect(err.message).toMatch(/past/i);
        expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    test('allows super admin to backdate a rate', async () => {
        prisma.product.findUnique.mockResolvedValue({ id: 1 });
        const newRate = { id: 5, product_id: 1, is_current: true };

        prisma.$transaction.mockImplementation(async (callback) => {
            const tx = {
                rateSheet: {
                    updateMany: jest.fn().mockResolvedValue({ count: 1 }),
                    create: jest.fn().mockResolvedValue(newRate)
                }
            };
            return callback(tx);
        });

        const req = makeReq({
            body: {
                product_id: 1,
                purchase_price: 40,
                selling_price: 60,
                effective_date: '2020-01-01'
            },
            user: { id: 1, role: 'admin', is_super_admin: true }
        });
        const res = makeRes();
        await createRate(req, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(201);
    });

    test('returns 400 when product_id is missing', async () => {
        const req = makeReq({
            body: { purchase_price: 40, selling_price: 60, effective_date: '2025-12-01' }
        });
        const res = makeRes();
        const next = jest.fn();
        await createRate(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(prisma.product.findUnique).not.toHaveBeenCalled();
    });

    test('returns 400 when purchase_price is negative', async () => {
        const req = makeReq({
            body: {
                product_id: 1,
                purchase_price: -5,
                selling_price: 60,
                effective_date: '2025-12-01'
            }
        });
        const res = makeRes();
        const next = jest.fn();
        await createRate(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(prisma.product.findUnique).not.toHaveBeenCalled();
    });

    test('returns 400 when selling_price is negative', async () => {
        const req = makeReq({
            body: {
                product_id: 1,
                purchase_price: 40,
                selling_price: -10,
                effective_date: '2025-12-01'
            }
        });
        const res = makeRes();
        const next = jest.fn();
        await createRate(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
    });
});

// ─── updateRate ───────────────────────────────────────────────────────────────

describe('updateRate', () => {
    const existingRate = {
        id: 5,
        product_id: 1,
        purchase_price: '30.00',
        selling_price: '50.00',
        effective_date: new Date('2025-01-01'),
        is_current: true
    };

    test('updates prices without changing effective date (in-place update)', async () => {
        prisma.rateSheet.findUnique.mockResolvedValue(existingRate);
        const updatedRate = { ...existingRate, selling_price: '55.00' };
        prisma.rateSheet.update.mockResolvedValue(updatedRate);

        const req = makeReq({
            params: { id: '5' },
            body: { purchase_price: 30, selling_price: 55 }
        });
        const res = makeRes();
        await updateRate(req, res, jest.fn());

        expect(prisma.rateSheet.update).toHaveBeenCalledWith(
            expect.objectContaining({ where: { id: 5 } })
        );
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith(updatedRate);
    });

    test('creates new rate entry when effective_date changes', async () => {
        prisma.rateSheet.findUnique.mockResolvedValue(existingRate);
        const newRate = { id: 6, product_id: 1, is_current: true };

        prisma.$transaction.mockImplementation(async (callback) => {
            const tx = {
                rateSheet: {
                    updateMany: jest.fn().mockResolvedValue({ count: 1 }),
                    create: jest.fn().mockResolvedValue(newRate)
                }
            };
            return callback(tx);
        });

        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        const tomorrowStr = tomorrow.toISOString().split('T')[0];

        const req = makeReq({
            params: { id: '5' },
            body: { purchase_price: 35, selling_price: 55, effective_date: tomorrowStr }
        });
        const res = makeRes();
        await updateRate(req, res, jest.fn());

        expect(prisma.$transaction).toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith(newRate);
    });

    test('throws 403 when non-super-admin tries to set a past effective_date', async () => {
        prisma.rateSheet.findUnique.mockResolvedValue(existingRate);

        const req = makeReq({
            params: { id: '5' },
            body: { effective_date: '2019-01-01' },
            user: { id: 1, role: 'admin', is_super_admin: false }
        });
        const res = makeRes();
        const next = jest.fn();
        await updateRate(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(403);
        expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    test('throws 404 when rate does not exist', async () => {
        prisma.rateSheet.findUnique.mockResolvedValue(null);

        const req = makeReq({ params: { id: '999' }, body: { selling_price: 50 } });
        const res = makeRes();
        const next = jest.fn();
        await updateRate(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(404);
        expect(err.message).toMatch(/not found/i);
    });

    test('throws 400 for non-numeric ID', async () => {
        const req = makeReq({ params: { id: 'abc' }, body: { selling_price: 50 } });
        const res = makeRes();
        const next = jest.fn();
        await updateRate(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(prisma.rateSheet.findUnique).not.toHaveBeenCalled();
    });

    test('throws 400 when update body has negative prices', async () => {
        const req = makeReq({
            params: { id: '5' },
            body: { selling_price: -10 }
        });
        const res = makeRes();
        const next = jest.fn();
        await updateRate(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(prisma.rateSheet.findUnique).not.toHaveBeenCalled();
    });
});

// ─── deactivateRate ────────────────────────────────────────────────────────────

describe('deactivateRate', () => {
    test('sets is_current to false and returns 200', async () => {
        prisma.rateSheet.update.mockResolvedValue({ id: 3, is_current: false });

        const req = makeReq({ params: { id: '3' } });
        const res = makeRes();
        await deactivateRate(req, res, jest.fn());

        expect(prisma.rateSheet.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: 3 },
                data: { is_current: false }
            })
        );
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({ message: expect.any(String) })
        );
    });

    test('throws 404 when rate not found (P2025)', async () => {
        const notFound = new Error('Not found');
        notFound.code = 'P2025';
        prisma.rateSheet.update.mockRejectedValue(notFound);

        const req = makeReq({ params: { id: '999' } });
        const res = makeRes();
        const next = jest.fn();
        await deactivateRate(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(404);
        expect(err.message).toMatch(/not found/i);
    });

    test('throws 400 for non-numeric ID', async () => {
        const req = makeReq({ params: { id: 'nope' } });
        const res = makeRes();
        const next = jest.fn();
        await deactivateRate(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(prisma.rateSheet.update).not.toHaveBeenCalled();
    });

    test('throws 400 for zero ID', async () => {
        const req = makeReq({ params: { id: '0' } });
        const res = makeRes();
        const next = jest.fn();
        await deactivateRate(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
    });

    test('throws 400 for negative ID', async () => {
        const req = makeReq({ params: { id: '-1' } });
        const res = makeRes();
        const next = jest.fn();
        await deactivateRate(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
    });
});
