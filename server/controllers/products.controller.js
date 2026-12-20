const prisma = require('../lib/prisma');
const asyncHandler = require('../middleware/asyncHandler');
const AppError = require('../utils/AppError');
const { schemas, validate, parseId } = require('../utils/validate');
const { DB_TRANSACTION_TIMEOUT_MS } = require('../utils/constants');
const { createAuditLog, AUDIT_ACTIONS } = require('../utils/auditLog');
const { notifySlack, SLACK_EVENTS } = require('../utils/slack');

const getAllProducts = asyncHandler(async (req, res) => {
    const { active } = req.query;
    const where = active !== 'all' ? { is_active: true } : {};

    const products = await prisma.product.findMany({
        where,
        include: { category: true },
        orderBy: [
            { category: { display_order: 'asc' } },
            { display_order: 'asc' }
        ]
    });
    res.status(200).json(products);
});

const getProductById = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'Product ID');
    const product = await prisma.product.findUnique({
        where: { id }
    });

    if (!product) throw new AppError('Product not found', 404);

    res.status(200).json(product);
});

/** Product names are unique among active products (case-insensitive); the database has no unique index. */
// Without this check an unknown category_id reaches the FK constraint, whose generic P2003 message
// ("Cannot delete: this record has associated data") makes no sense on a create or edit.
const assertCategoryExists = async (categoryId) => {
    if (!categoryId) return;
    const category = await prisma.category.findUnique({ where: { id: parseInt(categoryId, 10) }, select: { id: true } });
    if (!category) throw new AppError('Category not found', 400);
};

const assertNameFree = async (name, exceptId) => {
    const clash = await prisma.product.findFirst({
        where: {
            is_active: true,
            name: { equals: name.trim(), mode: 'insensitive' },
            ...(exceptId ? { id: { not: exceptId } } : {})
        },
        select: { id: true }
    });
    if (clash) throw new AppError('A product with that name already exists', 400);
};

const createProduct = asyncHandler(async (req, res) => {
    const data = validate(schemas.createProduct, req, res);
    if (!data) return;

    const { name, category_id, type, unit } = data;
    await assertNameFree(name);
    await assertCategoryExists(category_id);

    const maxOrder = await prisma.product.aggregate({
        where: { category_id: category_id ? parseInt(category_id) : null },
        _max: { display_order: true }
    });

    // Create the product AND its default rate atomically.
    // If the rate insert fails for any reason, the product is also rolled back —
    // you never end up with a product that has no rate entry.
    const now = new Date();
    now.setHours(0, 0, 0, 0);

    const product = await prisma.$transaction(async (tx) => {
        const p = await tx.product.create({
            data: {
                name,
                category_id: category_id ? parseInt(category_id) : null,
                type,
                unit,
                display_order: (maxOrder._max.display_order || 0) + 1
            },
            include: { category: true }
        });

        // Automatically create a default rate entry with 0 prices
        await tx.rateSheet.create({
            data: {
                product_id: p.id,
                purchase_price: '0.00',
                selling_price: '0.00',
                effective_date: now,
                is_current: true
            }
        });

        return p;
    }, { timeout: DB_TRANSACTION_TIMEOUT_MS }).catch(error => {
        if (error.code === 'P2002') throw new AppError('A product with that name already exists', 400);
        throw error;
    });

    await createAuditLog({
        userId: req.user.id,
        action: AUDIT_ACTIONS.PRODUCT_CREATED,
        tableName: 'products',
        recordId: product.id,
        newValues: { name: product.name, type: product.type, unit: product.unit, category_id: product.category_id },
        ipAddress: req.ip
    });

    void notifySlack(SLACK_EVENTS.PRODUCT_CREATED, {
        name: product.name,
        type: product.type,
        unit: product.unit,
        category: product.category?.name || 'Uncategorized',
        actorId: req.user.id
    });

    res.status(201).json(product);
});

const updateProduct = asyncHandler(async (req, res) => {
    const data = validate(schemas.updateProduct, req, res);
    if (!data) return;

    const id = parseId(req.params.id, 'Product ID');
    const { name, category_id, type, unit, is_active } = data;

    const oldProduct = await prisma.product.findUnique({
        where: { id },
        select: { name: true, type: true, unit: true, category_id: true, is_active: true }
    });
    if (!oldProduct) throw new AppError('Product not found', 404);

    // Check the name when it changes, or when an inactive product is switched back on under its old name.
    const nextName = name !== undefined ? name : oldProduct.name;
    if ((name !== undefined && name !== oldProduct.name) || (is_active === true && !oldProduct.is_active)) {
        await assertNameFree(nextName, id);
    }
    await assertCategoryExists(category_id);

    // Wrap both writes in a transaction so they succeed or fail together.
    // Without this, the product could be deactivated while its rates remain
    // marked as is_current if the second update were to fail.
    const product = await prisma.$transaction(async (tx) => {
        const p = await tx.product.update({
            where: { id },
            data: {
                name,
                category_id: category_id !== undefined ? (category_id ? parseInt(category_id, 10) : null) : undefined,
                type,
                unit,
                is_active
            },
            include: { category: true }
        });

        if (is_active === false) {
            await tx.rateSheet.updateMany({
                where: { product_id: id },
                data: { is_current: false }
            });
        }

        return p;
    }, { timeout: DB_TRANSACTION_TIMEOUT_MS }).catch(error => {
        if (error.code === 'P2025') throw new AppError('Product not found', 404);
        throw error;
    });

    await createAuditLog({
        userId: req.user.id,
        action: AUDIT_ACTIONS.PRODUCT_UPDATED,
        tableName: 'products',
        recordId: id,
        oldValues: { name: oldProduct.name, type: oldProduct.type, unit: oldProduct.unit, category_id: oldProduct.category_id, is_active: oldProduct.is_active },
        newValues: { name: product.name, type: product.type, unit: product.unit, category_id: product.category_id, is_active: product.is_active },
        ipAddress: req.ip
    });

    void notifySlack(SLACK_EVENTS.PRODUCT_UPDATED, {
        name: product.name,
        isActive: product.is_active,
        actorId: req.user.id
    });

    res.status(200).json(product);
});

const deleteProduct = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'Product ID');

    const productToDelete = await prisma.product.findUnique({
        where: { id },
        select: { name: true, unit: true, category_id: true }
    });
    if (!productToDelete) throw new AppError('Product not found', 404);

    // Both writes are atomic: either both succeed or neither does.
    await prisma.$transaction([
        prisma.product.update({
            where: { id },
            data: { is_active: false }
        }),
        prisma.rateSheet.updateMany({
            where: { product_id: id },
            data: { is_current: false }
        })
    ], { timeout: DB_TRANSACTION_TIMEOUT_MS }).catch(error => {
        if (error.code === 'P2025') throw new AppError('Product not found', 404);
        throw error;
    });

    await createAuditLog({
        userId: req.user.id,
        action: AUDIT_ACTIONS.PRODUCT_DELETED,
        tableName: 'products',
        recordId: id,
        oldValues: { name: productToDelete.name, unit: productToDelete.unit, category_id: productToDelete.category_id },
        ipAddress: req.ip
    });

    void notifySlack(SLACK_EVENTS.PRODUCT_DELETED, {
        name: productToDelete.name,
        actorId: req.user.id
    });

    res.status(200).json({ message: 'Product archived successfully' });
});

const updateProductOrder = asyncHandler(async (req, res) => {
    const data = validate(schemas.reorderProducts, req, res);
    if (!data) return;

    await prisma.$transaction(
        data.productOrders.map(({ id, display_order }) =>
            prisma.product.update({
                where: { id },
                data: { display_order }
            })
        ),
        { timeout: DB_TRANSACTION_TIMEOUT_MS }
    );

    await createAuditLog({
        userId: req.user.id,
        action: AUDIT_ACTIONS.PRODUCT_REORDERED,
        tableName: 'products',
        newValues: { affected_count: data.productOrders.length },
        ipAddress: req.ip
    });

    res.status(200).json({ message: 'Product order updated successfully' });
});

module.exports = {
    getAllProducts,
    getProductById,
    createProduct,
    updateProduct,
    deleteProduct,
    updateProductOrder
};
