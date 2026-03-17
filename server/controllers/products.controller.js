const prisma = require('../lib/prisma');
const asyncHandler = require('../middleware/asyncHandler');
const AppError = require('../utils/AppError');
const { schemas, validate } = require('../utils/validate');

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
    const product = await prisma.product.findUnique({
        where: { id: parseInt(req.params.id) }
    });

    if (!product) throw new AppError('Product not found', 404);

    res.status(200).json(product);
});

const createProduct = asyncHandler(async (req, res) => {
    const data = validate(schemas.createProduct, req, res);
    if (!data) return;

    const { name, category_id, type, unit } = data;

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
    }).catch(error => {
        if (error.code === 'P2002') throw new AppError('A product with that name already exists', 400);
        throw error;
    });

    res.status(201).json(product);
});

const updateProduct = asyncHandler(async (req, res) => {
    const data = validate(schemas.updateProduct, req, res);
    if (!data) return;

    const { id } = req.params;
    const { name, category_id, type, unit, is_active } = data;

    // Wrap both writes in a transaction so they succeed or fail together.
    // Without this, the product could be deactivated while its rates remain
    // marked as is_current if the second update were to fail.
    const product = await prisma.$transaction(async (tx) => {
        const p = await tx.product.update({
            where: { id: parseInt(id) },
            data: {
                name,
                category_id: category_id !== undefined ? (category_id ? parseInt(category_id) : null) : undefined,
                type,
                unit,
                is_active
            },
            include: { category: true }
        });

        if (is_active === false) {
            await tx.rateSheet.updateMany({
                where: { product_id: parseInt(id) },
                data: { is_current: false }
            });
        }

        return p;
    }).catch(error => {
        if (error.code === 'P2025') throw new AppError('Product not found', 404);
        throw error;
    });

    res.status(200).json(product);
});

const deleteProduct = asyncHandler(async (req, res) => {
    const { id } = req.params;

    // Both writes are atomic: either both succeed or neither does.
    await prisma.$transaction([
        prisma.product.update({
            where: { id: parseInt(id) },
            data: { is_active: false }
        }),
        prisma.rateSheet.updateMany({
            where: { product_id: parseInt(id) },
            data: { is_current: false }
        })
    ]).catch(error => {
        if (error.code === 'P2025') throw new AppError('Product not found', 404);
        throw error;
    });

    res.status(200).json({ message: 'Product archived successfully' });
});

const updateProductOrder = asyncHandler(async (req, res) => {
    const { productOrders } = req.body;

    if (!productOrders || !Array.isArray(productOrders)) {
        throw new AppError('Invalid productOrders format', 400);
    }

    await prisma.$transaction(
        productOrders.map(({ id, display_order }) =>
            prisma.product.update({
                where: { id },
                data: { display_order }
            })
        )
    );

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
