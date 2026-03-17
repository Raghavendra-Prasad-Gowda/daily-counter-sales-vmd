const { PrismaClient } = require('@prisma/client');
const logger = require('../config/logger');
const { schemas, validate } = require('../utils/validate');

const prisma = new PrismaClient();

const getAllProducts = async (req, res) => {
    try {
        const { active } = req.query;
        const where = {};

        if (active !== 'all') {
            where.is_active = true;
        }

        const products = await prisma.product.findMany({
            where,
            include: { category: true },
            orderBy: [
                { category: { display_order: 'asc' } },
                { display_order: 'asc' }
            ]
        });
        res.status(200).json(products);
    } catch (error) {
        logger.error('Error in getAllProducts:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

const getProductById = async (req, res) => {
    try {
        const { id } = req.params;
        const product = await prisma.product.findUnique({
            where: { id: parseInt(id) }
        });

        if (!product) {
            return res.status(404).json({ message: 'Product not found' });
        }

        res.status(200).json(product);
    } catch (error) {
        logger.error('Error in getProductById:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

const createProduct = async (req, res) => {
    try {
        const data = validate(schemas.createProduct, req, res);
        if (!data) return;

        const { name, category_id, type, unit } = data;

        const maxOrder = await prisma.product.aggregate({
            where: { category_id: category_id ? parseInt(category_id) : null },
            _max: { display_order: true }
        });

        const product = await prisma.product.create({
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
        const now = new Date();
        now.setHours(0, 0, 0, 0);

        await prisma.rateSheet.create({
            data: {
                product_id: product.id,
                purchase_price: '0.00',
                selling_price: '0.00',
                effective_date: now,
                is_current: true
            }
        });

        res.status(201).json(product);
    } catch (error) {
        if (error.code === 'P2002') {
            res.status(400).json({ message: 'A product with that name already exists' });
        } else {
            logger.error('Error in createProduct:', error);
            res.status(500).json({ message: 'Internal server error' });
        }
    }
};

const updateProduct = async (req, res) => {
    try {
        const data = validate(schemas.updateProduct, req, res);
        if (!data) return;

        const { id } = req.params;
        const { name, category_id, type, unit, is_active } = data;

        const product = await prisma.product.update({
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

        // If product is being deactivated, mark all current rates as not current
        if (is_active === false) {
            await prisma.rateSheet.updateMany({
                where: { product_id: parseInt(id) },
                data: { is_current: false }
            });
        }

        res.status(200).json(product);
    } catch (error) {
        if (error.code === 'P2025') {
            res.status(404).json({ message: 'Product not found' });
        } else {
            logger.error('Error in updateProduct:', error);
            res.status(500).json({ message: 'Internal server error' });
        }
    }
};

const deleteProduct = async (req, res) => {
    try {
        const { id } = req.params;

        await prisma.product.update({
            where: { id: parseInt(id) },
            data: { is_active: false }
        });

        await prisma.rateSheet.updateMany({
            where: { product_id: parseInt(id) },
            data: { is_current: false }
        });

        res.status(200).json({ message: 'Product archived successfully' });
    } catch (error) {
        if (error.code === 'P2025') {
            res.status(404).json({ message: 'Product not found' });
        } else {
            logger.error('Error in deleteProduct:', error);
            res.status(500).json({ message: 'Internal server error' });
        }
    }
};

const updateProductOrder = async (req, res) => {
    try {
        const { productOrders } = req.body;

        if (!productOrders || !Array.isArray(productOrders)) {
            return res.status(400).json({ message: 'Invalid productOrders format' });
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
    } catch (error) {
        logger.error('Error in updateProductOrder:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

module.exports = {
    getAllProducts,
    getProductById,
    createProduct,
    updateProduct,
    deleteProduct,
    updateProductOrder
};
