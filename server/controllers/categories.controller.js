const prisma = require('../lib/prisma');
const asyncHandler = require('../middleware/asyncHandler');
const AppError = require('../utils/AppError');
const { schemas, validate } = require('../utils/validate');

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

    res.status(201).json(category);
});

const updateCategory = asyncHandler(async (req, res) => {
    const data = validate(schemas.updateCategory, req, res);
    if (!data) return;

    const { id } = req.params;
    const { name, description, is_active } = data;

    const result = await prisma.$transaction(async (tx) => {
        const category = await tx.category.update({
            where: { id: parseInt(id) },
            data: { name, description, is_active }
        });

        // If category is being deactivated, cascade to products and rates
        if (is_active === false) {
            const products = await tx.product.findMany({
                where: { category_id: parseInt(id) },
                select: { id: true }
            });

            const productIds = products.map(p => p.id);

            if (productIds.length > 0) {
                await tx.product.updateMany({
                    where: { category_id: parseInt(id) },
                    data: { is_active: false }
                });

                await tx.rateSheet.updateMany({
                    where: { product_id: { in: productIds } },
                    data: { is_current: false }
                });
            }
        }

        return category;
    }).catch(error => {
        if (error.code === 'P2002') throw new AppError('Category name already exists', 400);
        if (error.code === 'P2025') throw new AppError('Category not found', 404);
        throw error;
    });

    res.status(200).json(result);
});

const deleteCategory = asyncHandler(async (req, res) => {
    const { id } = req.params;

    const result = await prisma.$transaction(async (tx) => {
        const category = await tx.category.update({
            where: { id: parseInt(id) },
            data: { is_active: false }
        });

        const products = await tx.product.findMany({
            where: { category_id: parseInt(id) },
            select: { id: true }
        });

        const productIds = products.map(p => p.id);

        if (productIds.length > 0) {
            await tx.product.updateMany({
                where: { category_id: parseInt(id) },
                data: { is_active: false }
            });

            await tx.rateSheet.updateMany({
                where: { product_id: { in: productIds } },
                data: { is_current: false }
            });
        }

        return category;
    }).catch(error => {
        if (error.code === 'P2025') throw new AppError('Category not found', 404);
        throw error;
    });

    res.status(200).json(result);
});

const updateCategoryOrder = asyncHandler(async (req, res) => {
    const { categoryOrders } = req.body;

    if (!categoryOrders || !Array.isArray(categoryOrders)) {
        throw new AppError('Invalid categoryOrders format', 400);
    }

    await prisma.$transaction(
        categoryOrders.map(({ id, display_order }) =>
            prisma.category.update({
                where: { id },
                data: { display_order }
            })
        )
    );

    res.status(200).json({ message: 'Category order updated successfully' });
});

module.exports = {
    getCategories,
    createCategory,
    updateCategory,
    deleteCategory,
    updateCategoryOrder
};
