/**
 * Tests for categories.controller.js — getCategories, createCategory,
 * updateCategory, deleteCategory, updateCategoryOrder.
 *
 * Prisma is mocked so tests run without a database.
 */

process.env.JWT_SECRET = 'test-secret-for-unit-tests';

jest.mock('../lib/prisma', () => ({
    category: {
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        aggregate: jest.fn()
    },
    product: {
        findMany: jest.fn(),
        updateMany: jest.fn()
    },
    rateSheet: {
        updateMany: jest.fn()
    },
    $transaction: jest.fn()
}));

const prisma = require('../lib/prisma');
const {
    getCategories,
    createCategory,
    updateCategory,
    deleteCategory,
    updateCategoryOrder
} = require('../controllers/categories.controller');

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

// ─── getCategories ─────────────────────────────────────────────────────────────

describe('getCategories', () => {
    test('returns all categories when active query param is not "true"', async () => {
        const cats = [
            { id: 1, name: 'Dairy', is_active: true, _count: { products: 3 } },
            { id: 2, name: 'Old', is_active: false, _count: { products: 0 } }
        ];
        prisma.category.findMany.mockResolvedValue(cats);

        const req = makeReq({ query: {} });
        const res = makeRes();
        await getCategories(req, res, jest.fn());

        expect(prisma.category.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ where: {} })
        );
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith(cats);
    });

    test('returns only active categories when active=true', async () => {
        const cats = [{ id: 1, name: 'Dairy', is_active: true, _count: { products: 2 } }];
        prisma.category.findMany.mockResolvedValue(cats);

        const req = makeReq({ query: { active: 'true' } });
        const res = makeRes();
        await getCategories(req, res, jest.fn());

        expect(prisma.category.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ where: { is_active: true } })
        );
        expect(res.json).toHaveBeenCalledWith(cats);
    });

    test('returns empty array when no categories exist', async () => {
        prisma.category.findMany.mockResolvedValue([]);

        const req = makeReq({ query: {} });
        const res = makeRes();
        await getCategories(req, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith([]);
    });

    test('orders categories by display_order ascending', async () => {
        prisma.category.findMany.mockResolvedValue([]);

        const req = makeReq({ query: {} });
        const res = makeRes();
        await getCategories(req, res, jest.fn());

        expect(prisma.category.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ orderBy: { display_order: 'asc' } })
        );
    });
});

// ─── createCategory ────────────────────────────────────────────────────────────

describe('createCategory', () => {
    test('creates category with incremented display_order and returns 201', async () => {
        const created = { id: 3, name: 'Beverages', is_active: true, display_order: 3 };
        prisma.category.aggregate.mockResolvedValue({ _max: { display_order: 2 } });
        prisma.category.create.mockResolvedValue(created);

        const req = makeReq({ body: { name: 'Beverages', description: 'Drinks' } });
        const res = makeRes();
        await createCategory(req, res, jest.fn());

        expect(prisma.category.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    name: 'Beverages',
                    description: 'Drinks',
                    display_order: 3,
                    is_active: true
                })
            })
        );
        expect(res.status).toHaveBeenCalledWith(201);
        expect(res.json).toHaveBeenCalledWith(created);
    });

    test('assigns display_order 1 when no categories exist yet', async () => {
        prisma.category.aggregate.mockResolvedValue({ _max: { display_order: null } });
        prisma.category.create.mockResolvedValue({ id: 1, name: 'Dairy', display_order: 1 });

        const req = makeReq({ body: { name: 'Dairy' } });
        const res = makeRes();
        await createCategory(req, res, jest.fn());

        expect(prisma.category.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({ display_order: 1 })
            })
        );
    });

    test('returns 400 when name is missing', async () => {
        const req = makeReq({ body: {} });
        const res = makeRes();
        const next = jest.fn();
        await createCategory(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(prisma.category.create).not.toHaveBeenCalled();
    });

    test('returns 400 when name is empty string', async () => {
        const req = makeReq({ body: { name: '' } });
        const res = makeRes();
        const next = jest.fn();
        await createCategory(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(prisma.category.create).not.toHaveBeenCalled();
    });

    test('returns 400 when description exceeds 500 characters', async () => {
        const req = makeReq({ body: { name: 'Dairy', description: 'x'.repeat(501) } });
        const res = makeRes();
        const next = jest.fn();
        await createCategory(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(prisma.category.create).not.toHaveBeenCalled();
    });

    test('throws 400 AppError on duplicate name (P2002)', async () => {
        prisma.category.aggregate.mockResolvedValue({ _max: { display_order: 1 } });
        const dupError = new Error('Unique constraint');
        dupError.code = 'P2002';
        prisma.category.create.mockRejectedValue(dupError);

        const req = makeReq({ body: { name: 'Dairy' } });
        const res = makeRes();
        const next = jest.fn();
        await createCategory(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(err.message).toMatch(/already exists/i);
    });

    test('creates category without optional description', async () => {
        prisma.category.aggregate.mockResolvedValue({ _max: { display_order: 0 } });
        prisma.category.create.mockResolvedValue({ id: 2, name: 'Dairy', display_order: 1 });

        const req = makeReq({ body: { name: 'Dairy' } });
        const res = makeRes();
        await createCategory(req, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(201);
    });
});

// ─── updateCategory ────────────────────────────────────────────────────────────

describe('updateCategory', () => {
    test('updates category name and description', async () => {
        const updated = { id: 1, name: 'Updated Name', is_active: true };
        prisma.$transaction.mockImplementation(async (callback) => {
            const tx = {
                category: { update: jest.fn().mockResolvedValue(updated) },
                product: { findMany: jest.fn().mockResolvedValue([]) },
            };
            return callback(tx);
        });

        const req = makeReq({
            params: { id: '1' },
            body: { name: 'Updated Name', description: 'New desc' }
        });
        const res = makeRes();
        await updateCategory(req, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith(updated);
    });

    test('cascades deactivation to products and rates when is_active=false', async () => {
        let capturedTx = null;
        prisma.$transaction.mockImplementation(async (callback) => {
            const tx = {
                category: {
                    update: jest.fn().mockResolvedValue({ id: 1, is_active: false })
                },
                product: {
                    findMany: jest.fn().mockResolvedValue([{ id: 10 }, { id: 11 }]),
                    updateMany: jest.fn().mockResolvedValue({ count: 2 })
                },
                rateSheet: {
                    updateMany: jest.fn().mockResolvedValue({ count: 2 })
                }
            };
            capturedTx = tx;
            return callback(tx);
        });

        const req = makeReq({
            params: { id: '1' },
            body: { is_active: false }
        });
        const res = makeRes();
        await updateCategory(req, res, jest.fn());

        expect(capturedTx.product.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { category_id: 1 },
                data: { is_active: false }
            })
        );
        expect(capturedTx.rateSheet.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { product_id: { in: [10, 11] } },
                data: { is_current: false }
            })
        );
    });

    test('does NOT cascade when deactivating a category with no products', async () => {
        let capturedTx = null;
        prisma.$transaction.mockImplementation(async (callback) => {
            const tx = {
                category: {
                    update: jest.fn().mockResolvedValue({ id: 1, is_active: false })
                },
                product: {
                    findMany: jest.fn().mockResolvedValue([]),
                    updateMany: jest.fn()
                },
                rateSheet: {
                    updateMany: jest.fn()
                }
            };
            capturedTx = tx;
            return callback(tx);
        });

        const req = makeReq({
            params: { id: '1' },
            body: { is_active: false }
        });
        const res = makeRes();
        await updateCategory(req, res, jest.fn());

        expect(capturedTx.product.updateMany).not.toHaveBeenCalled();
        expect(capturedTx.rateSheet.updateMany).not.toHaveBeenCalled();
    });

    test('throws 400 for non-numeric ID', async () => {
        const req = makeReq({ params: { id: 'abc' }, body: { name: 'X' } });
        const res = makeRes();
        const next = jest.fn();
        await updateCategory(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
    });

    test('throws 404 when category not found (P2025)', async () => {
        const notFound = new Error('Not found');
        notFound.code = 'P2025';
        prisma.$transaction.mockRejectedValue(notFound);

        const req = makeReq({
            params: { id: '999' },
            body: { name: 'X' }
        });
        const res = makeRes();
        const next = jest.fn();
        await updateCategory(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(404);
    });

    test('throws 400 on duplicate name (P2002)', async () => {
        const dupError = new Error('Unique constraint');
        dupError.code = 'P2002';
        prisma.$transaction.mockRejectedValue(dupError);

        const req = makeReq({
            params: { id: '2' },
            body: { name: 'Dairy' }
        });
        const res = makeRes();
        const next = jest.fn();
        await updateCategory(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(err.message).toMatch(/already exists/i);
    });
});

// ─── deleteCategory ────────────────────────────────────────────────────────────

describe('deleteCategory', () => {
    test('archives category and its products and rates atomically', async () => {
        let capturedTx = null;
        prisma.$transaction.mockImplementation(async (callback) => {
            const tx = {
                category: {
                    update: jest.fn().mockResolvedValue({ id: 1, is_active: false })
                },
                product: {
                    findMany: jest.fn().mockResolvedValue([{ id: 5 }, { id: 6 }]),
                    updateMany: jest.fn().mockResolvedValue({ count: 2 })
                },
                rateSheet: {
                    updateMany: jest.fn().mockResolvedValue({ count: 2 })
                }
            };
            capturedTx = tx;
            return callback(tx);
        });

        const req = makeReq({ params: { id: '1' } });
        const res = makeRes();
        await deleteCategory(req, res, jest.fn());

        expect(capturedTx.category.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: 1 },
                data: { is_active: false }
            })
        );
        expect(capturedTx.product.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({ where: { category_id: 1 }, data: { is_active: false } })
        );
        expect(capturedTx.rateSheet.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { product_id: { in: [5, 6] } },
                data: { is_current: false }
            })
        );
        expect(res.status).toHaveBeenCalledWith(200);
    });

    test('archives category with no products without touching products/rates', async () => {
        let capturedTx = null;
        prisma.$transaction.mockImplementation(async (callback) => {
            const tx = {
                category: {
                    update: jest.fn().mockResolvedValue({ id: 2, is_active: false })
                },
                product: {
                    findMany: jest.fn().mockResolvedValue([]),
                    updateMany: jest.fn()
                },
                rateSheet: {
                    updateMany: jest.fn()
                }
            };
            capturedTx = tx;
            return callback(tx);
        });

        const req = makeReq({ params: { id: '2' } });
        const res = makeRes();
        await deleteCategory(req, res, jest.fn());

        expect(capturedTx.product.updateMany).not.toHaveBeenCalled();
        expect(capturedTx.rateSheet.updateMany).not.toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(200);
    });

    test('throws 400 for non-numeric ID', async () => {
        const req = makeReq({ params: { id: 'xyz' } });
        const res = makeRes();
        const next = jest.fn();
        await deleteCategory(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    test('throws 404 when category not found (P2025)', async () => {
        const notFound = new Error('Not found');
        notFound.code = 'P2025';
        prisma.$transaction.mockRejectedValue(notFound);

        const req = makeReq({ params: { id: '999' } });
        const res = makeRes();
        const next = jest.fn();
        await deleteCategory(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(404);
        expect(err.message).toMatch(/not found/i);
    });
});

// ─── updateCategoryOrder ───────────────────────────────────────────────────────

describe('updateCategoryOrder', () => {
    test('reorders categories and returns success message', async () => {
        prisma.$transaction.mockResolvedValue([]);

        const req = makeReq({
            body: {
                categoryOrders: [
                    { id: 1, display_order: 2 },
                    { id: 2, display_order: 1 }
                ]
            }
        });
        const res = makeRes();
        await updateCategoryOrder(req, res, jest.fn());

        expect(prisma.$transaction).toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({ message: expect.stringMatching(/updated/i) })
        );
    });

    test('returns 400 when categoryOrders is empty', async () => {
        const req = makeReq({ body: { categoryOrders: [] } });
        const res = makeRes();
        const next = jest.fn();
        await updateCategoryOrder(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    test('returns 400 when categoryOrders is missing', async () => {
        const req = makeReq({ body: {} });
        const res = makeRes();
        const next = jest.fn();
        await updateCategoryOrder(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
    });

    test('returns 400 when an item has non-positive category id', async () => {
        const req = makeReq({
            body: {
                categoryOrders: [{ id: 0, display_order: 1 }]
            }
        });
        const res = makeRes();
        const next = jest.fn();
        await updateCategoryOrder(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
    });
});
