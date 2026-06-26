const prisma = require('../lib/prisma');
const asyncHandler = require('../middleware/asyncHandler');
const AppError = require('../utils/AppError');
const { schemas, validate, parseId } = require('../utils/validate');
const { DB_TRANSACTION_TIMEOUT_MS } = require('../utils/constants');
const { createAuditLog, AUDIT_ACTIONS } = require('../utils/auditLog');
const { notifySlack, SLACK_EVENTS } = require('../utils/slack');

/**
 * Deactivates all products belonging to a category and marks their rates as not current.
 * Used by both updateCategory (is_active=false) and deleteCategory.
 */
const deactivateCategoryProducts = async (tx, categoryId) => {
    const products = await tx.product.findMany({
        where: { category_id: categoryId },
        select: { id: true }
    });
    const productIds = products.map(p => p.id);
    if (productIds.length > 0) {
        await tx.product.updateMany({
            where: { category_id: categoryId },
            data: { is_active: false }
        });
        await tx.rateSheet.updateMany({
            where: { product_id: { in: productIds } },
            data: { is_current: false }
        });
    }
};

const getCategories = asyncHandler(async (req, res) => {
    const { active } = req.query;
    const where = active === 'true' ? { is_active: true } : {};

    const categories = await prisma.category.findMany({
        where,
        orderBy: { display_order: 'asc' },
        include: {
            _count: { select: { products: true } }
        }
    });
    res.status(200).json(categories);
});

const createCategory = asyncHandler(async (req, res) => {
    const data = validate(schemas.createCategory, req, res);
    if (!data) return;

    const { name, description } = data;

    const maxOrder = await prisma.category.aggregate({
        _max: { display_order: true }
    });

    const category = await prisma.category.create({
        data: {
            name,
            description,
            is_active: true,
            display_order: (maxOrder._max.display_order || 0) + 1
        }
    }).catch(error => {
        if (error.code === 'P2002') throw new AppError('Category name already exists', 400);
        throw error;
    });

    await createAuditLog({
        userId: req.user.id,
        action: AUDIT_ACTIONS.CATEGORY_CREATED,
        tableName: 'categories',
        recordId: category.id,
        newValues: { name: category.name, description: category.description },
        ipAddress: req.ip
    });

    void notifySlack(SLACK_EVENTS.CATEGORY_CREATED, {
        name: category.name,
        description: category.description,
        actorId: req.user.id
    });

    res.status(201).json(category);
});

const updateCategory = asyncHandler(async (req, res) => {
    const data = validate(schemas.updateCategory, req, res);
    if (!data) return;

    const id = parseId(req.params.id, 'Category ID');
    const { name, description, is_active } = data;

    const oldCategory = await prisma.category.findUnique({
        where: { id },
        select: { name: true, description: true, is_active: true }
    });
    if (!oldCategory) throw new AppError('Category not found', 404);

    const result = await prisma.$transaction(async (tx) => {
        const category = await tx.category.update({
            where: { id },
            data: { name, description, is_active }
        });

        // If category is being deactivated, cascade to products and rates
        if (is_active === false) {
            await deactivateCategoryProducts(tx, id);
        }

        return category;
    }, { timeout: DB_TRANSACTION_TIMEOUT_MS }).catch(error => {
        if (error.code === 'P2002') throw new AppError('Category name already exists', 400);
        if (error.code === 'P2025') throw new AppError('Category not found', 404);
        throw error;
    });

    await createAuditLog({
        userId: req.user.id,
        action: AUDIT_ACTIONS.CATEGORY_UPDATED,
        tableName: 'categories',
        recordId: id,
        oldValues: { name: oldCategory.name, description: oldCategory.description, is_active: oldCategory.is_active },
        newValues: { name: result.name, description: result.description, is_active: result.is_active },
        ipAddress: req.ip
    });

    void notifySlack(SLACK_EVENTS.CATEGORY_UPDATED, {
        name: result.name,
        isActive: result.is_active,
        actorId: req.user.id
    });

    res.status(200).json(result);
});

const deleteCategory = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'Category ID');

    const categoryToDelete = await prisma.category.findUnique({
        where: { id },
        select: { name: true }
    });
    if (!categoryToDelete) throw new AppError('Category not found', 404);

    const result = await prisma.$transaction(async (tx) => {
        const category = await tx.category.update({
            where: { id },
            data: { is_active: false }
        });

        await deactivateCategoryProducts(tx, id);

        return category;
    }, { timeout: DB_TRANSACTION_TIMEOUT_MS }).catch(error => {
        if (error.code === 'P2025') throw new AppError('Category not found', 404);
        throw error;
    });

    await createAuditLog({
        userId: req.user.id,
        action: AUDIT_ACTIONS.CATEGORY_DELETED,
        tableName: 'categories',
        recordId: id,
        oldValues: { name: categoryToDelete.name },
        ipAddress: req.ip
    });

    void notifySlack(SLACK_EVENTS.CATEGORY_DELETED, {
        name: categoryToDelete.name,
        actorId: req.user.id
    });

    res.status(200).json(result);
});

const updateCategoryOrder = asyncHandler(async (req, res) => {
    const data = validate(schemas.reorderCategories, req, res);
    if (!data) return;

    await prisma.$transaction(
        data.categoryOrders.map(({ id, display_order }) =>
            prisma.category.update({
                where: { id },
                data: { display_order }
            })
        ),
        { timeout: DB_TRANSACTION_TIMEOUT_MS }
    );

    await createAuditLog({
        userId: req.user.id,
        action: AUDIT_ACTIONS.CATEGORY_REORDERED,
        tableName: 'categories',
        newValues: { affected_count: data.categoryOrders.length },
        ipAddress: req.ip
    });

    res.status(200).json({ message: 'Category order updated successfully' });
});

module.exports = {
    getCategories,
    createCategory,
    updateCategory,
    deleteCategory,
    updateCategoryOrder
};
