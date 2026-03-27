/**
 * Tests for products.controller.js — CRUD operations.
 *
 * Prisma is mocked so tests run without a database.
 */

process.env.JWT_SECRET = 'test-secret-for-unit-tests';

jest.mock('../lib/prisma', () => ({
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

const prisma = require('../lib/prisma');
const {
    getAllProducts,
    getProductById,
    createProduct,
    updateProduct,
    deleteProduct,
    updateProductOrder
} = require('../controllers/products.controller');

// Minimal req/res/next helpers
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

// ─── getAllProducts ────────────────────────────────────────────────────────────

describe('getAllProducts', () => {
    test('returns only active products by default', async () => {
        const products = [{ id: 1, name: 'Milk', is_active: true }];
        prisma.product.findMany.mockResolvedValue(products);

        const req = makeReq({ query: {} });
        const res = makeRes();
        await getAllProducts(req, res, jest.fn());

        expect(prisma.product.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ where: { is_active: true } })
        );
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith(products);
    });

    test('returns all products when active=all', async () => {
        const products = [
            { id: 1, name: 'Milk', is_active: true },
            { id: 2, name: 'Curd', is_active: false }
        ];
        prisma.product.findMany.mockResolvedValue(products);

        const req = makeReq({ query: { active: 'all' } });
        const res = makeRes();
        await getAllProducts(req, res, jest.fn());

        expect(prisma.product.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ where: {} })
        );
    });
});

// ─── getProductById ───────────────────────────────────────────────────────────

describe('getProductById', () => {
    test('returns 200 with product when found', async () => {
        const product = { id: 3, name: 'Butter' };
        prisma.product.findUnique.mockResolvedValue(product);

        const req = makeReq({ params: { id: '3' } });
        const res = makeRes();
        await getProductById(req, res, jest.fn());

        expect(prisma.product.findUnique).toHaveBeenCalledWith({ where: { id: 3 } });
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith(product);
    });

    test('throws 404 when product is not found', async () => {
        prisma.product.findUnique.mockResolvedValue(null);

        const req = makeReq({ params: { id: '999' } });
        const res = makeRes();
        const next = jest.fn();
        await getProductById(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(404);
        expect(err.message).toMatch(/not found/i);
    });

    test('throws 400 for non-numeric ID', async () => {
        const req = makeReq({ params: { id: 'abc' } });
        const res = makeRes();
        const next = jest.fn();
        await getProductById(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(prisma.product.findUnique).not.toHaveBeenCalled();
    });

    test('throws 400 for negative ID', async () => {
        const req = makeReq({ params: { id: '-5' } });
        const res = makeRes();
        const next = jest.fn();
        await getProductById(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
    });
});

// ─── createProduct ────────────────────────────────────────────────────────────

describe('createProduct', () => {
    test('creates product with default rate in a transaction', async () => {
        const created = { id: 7, name: 'Paneer', category: null };
        prisma.product.aggregate.mockResolvedValue({ _max: { display_order: 2 } });
        prisma.$transaction.mockImplementation(async (callback) => {
            const tx = {
                product: { create: jest.fn().mockResolvedValue(created) },
                rateSheet: { create: jest.fn().mockResolvedValue({}) }
            };
            return callback(tx);
        });

        const req = makeReq({ body: { name: 'Paneer', unit: 'Kilograms', category_id: null } });
        const res = makeRes();
        await createProduct(req, res, jest.fn());

        expect(prisma.$transaction).toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(201);
        expect(res.json).toHaveBeenCalledWith(created);
    });

    test('returns 400 when validation fails (missing unit)', async () => {
        const req = makeReq({ body: { name: 'Paneer' } }); // unit missing
        const res = makeRes();
        const next = jest.fn();
        await createProduct(req, res, next);

        // validate() sends 400 directly
        expect(res.status).toHaveBeenCalledWith(400);
        expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    test('surfaces duplicate name error as 400 AppError', async () => {
        prisma.product.aggregate.mockResolvedValue({ _max: { display_order: 0 } });
        const dupError = new Error('Unique constraint');
        dupError.code = 'P2002';
        prisma.$transaction.mockRejectedValue(dupError);

        const req = makeReq({ body: { name: 'Milk', unit: 'Liters' } });
        const res = makeRes();
        const next = jest.fn();
        await createProduct(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(err.message).toMatch(/already exists/i);
    });
});

// ─── updateProduct ────────────────────────────────────────────────────────────

describe('updateProduct', () => {
    test('updates product name and unit', async () => {
        const updated = { id: 5, name: 'Butter Deluxe', unit: 'Kg', is_active: true, category: null };
        prisma.$transaction.mockImplementation(async (callback) => {
            const tx = {
                product: { update: jest.fn().mockResolvedValue(updated) },
                rateSheet: { updateMany: jest.fn() }
            };
            return callback(tx);
        });

        const req = makeReq({
            params: { id: '5' },
            body: { name: 'Butter Deluxe', unit: 'Kg' }
        });
        const res = makeRes();
        await updateProduct(req, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith(updated);
    });

    test('deactivates rates when product is set is_active=false', async () => {
        let capturedTx = null;
        prisma.$transaction.mockImplementation(async (callback) => {
            const tx = {
                product: { update: jest.fn().mockResolvedValue({ id: 5, is_active: false }) },
                rateSheet: { updateMany: jest.fn().mockResolvedValue({ count: 2 }) }
            };
            capturedTx = tx;
            return callback(tx);
        });

        const req = makeReq({
            params: { id: '5' },
            body: { is_active: false }
        });
        const res = makeRes();
        await updateProduct(req, res, jest.fn());

        expect(capturedTx.rateSheet.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { product_id: 5 },
                data: { is_current: false }
            })
        );
        expect(res.status).toHaveBeenCalledWith(200);
    });

    test('does NOT deactivate rates when product remains active', async () => {
        let capturedTx = null;
        prisma.$transaction.mockImplementation(async (callback) => {
            const tx = {
                product: { update: jest.fn().mockResolvedValue({ id: 5, is_active: true }) },
                rateSheet: { updateMany: jest.fn() }
            };
            capturedTx = tx;
            return callback(tx);
        });

        const req = makeReq({
            params: { id: '5' },
            body: { name: 'New Name' }
        });
        const res = makeRes();
        await updateProduct(req, res, jest.fn());

        expect(capturedTx.rateSheet.updateMany).not.toHaveBeenCalled();
    });

    test('throws 400 for non-numeric ID', async () => {
        const req = makeReq({ params: { id: 'xyz' }, body: { name: 'X' } });
        const res = makeRes();
        const next = jest.fn();
        await updateProduct(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    test('throws 404 when product not found (P2025)', async () => {
        const notFound = new Error('Not found');
        notFound.code = 'P2025';
        prisma.$transaction.mockRejectedValue(notFound);

        const req = makeReq({ params: { id: '999' }, body: { name: 'X' } });
        const res = makeRes();
        const next = jest.fn();
        await updateProduct(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(404);
    });

    test('returns 400 when name is empty string', async () => {
        const req = makeReq({ params: { id: '5' }, body: { name: '' } });
        const res = makeRes();
        const next = jest.fn();
        await updateProduct(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(prisma.$transaction).not.toHaveBeenCalled();
    });
});

// ─── updateProductOrder ────────────────────────────────────────────────────────

describe('updateProductOrder', () => {
    test('reorders products and returns success message', async () => {
        prisma.$transaction.mockResolvedValue([]);

        const req = makeReq({
            body: {
                productOrders: [
                    { id: 1, display_order: 2 },
                    { id: 2, display_order: 1 }
                ]
            }
        });
        const res = makeRes();
        await updateProductOrder(req, res, jest.fn());

        expect(prisma.$transaction).toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({ message: expect.stringMatching(/updated/i) })
        );
    });

    test('returns 400 when productOrders is empty', async () => {
        const req = makeReq({ body: { productOrders: [] } });
        const res = makeRes();
        const next = jest.fn();
        await updateProductOrder(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    test('returns 400 when productOrders is missing', async () => {
        const req = makeReq({ body: {} });
        const res = makeRes();
        const next = jest.fn();
        await updateProductOrder(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
    });

    test('returns 400 when an item has non-positive product id', async () => {
        const req = makeReq({
            body: { productOrders: [{ id: 0, display_order: 1 }] }
        });
        const res = makeRes();
        const next = jest.fn();
        await updateProductOrder(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
    });

    test('returns 400 when display_order is negative', async () => {
        const req = makeReq({
            body: { productOrders: [{ id: 1, display_order: -1 }] }
        });
        const res = makeRes();
        const next = jest.fn();
        await updateProductOrder(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
    });
});

// ─── deleteProduct ────────────────────────────────────────────────────────────

describe('deleteProduct', () => {
    test('archives product and its rates atomically', async () => {
        // The controller passes the array of Prisma call results to $transaction.
        // The mock functions return undefined by default; what matters is that
        // $transaction is called and that both Prisma methods were invoked.
        prisma.product.update.mockReturnValue(Promise.resolve({ id: 5 }));
        prisma.rateSheet.updateMany.mockReturnValue(Promise.resolve({ count: 1 }));
        prisma.$transaction.mockResolvedValue([{ id: 5 }, { count: 1 }]);

        const req = makeReq({ params: { id: '5' } });
        const res = makeRes();
        await deleteProduct(req, res, jest.fn());

        expect(prisma.$transaction).toHaveBeenCalled();
        expect(prisma.product.update).toHaveBeenCalledWith(
            expect.objectContaining({ where: { id: 5 }, data: { is_active: false } })
        );
        expect(prisma.rateSheet.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({ where: { product_id: 5 }, data: { is_current: false } })
        );
        expect(res.status).toHaveBeenCalledWith(200);
    });

    test('throws 400 for non-numeric ID', async () => {
        const req = makeReq({ params: { id: 'notanumber' } });
        const res = makeRes();
        const next = jest.fn();
        await deleteProduct(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    test('throws 404 when product does not exist', async () => {
        const notFound = new Error('Not found');
        notFound.code = 'P2025';
        prisma.$transaction.mockRejectedValue(notFound);

        const req = makeReq({ params: { id: '99' } });
        const res = makeRes();
        const next = jest.fn();
        await deleteProduct(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(404);
    });
});
