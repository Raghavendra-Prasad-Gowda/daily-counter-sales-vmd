const { PrismaClient } = require('@prisma/client');
const logger = require('../config/logger');
const { schemas, validate } = require('../utils/validate');

const prisma = new PrismaClient();

const getCategories = async (req, res) => {
    try {
        const { active } = req.query;
        const where = {};

        if (active === 'true') {
            where.is_active = true;
        }

        const categories = await prisma.category.findMany({
            where,
            orderBy: { display_order: 'asc' },
            include: {
                _count: { select: { products: true } }
            }
        });
        res.status(200).json(categories);
    } catch (error) {
        logger.error('Error in getCategories:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

const createCategory = async (req, res) => {
    try {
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
        });
        res.status(201).json(category);
    } catch (error) {
        if (error.code === 'P2002') {
            res.status(400).json({ message: 'Category name already exists' });
        } else {
            logger.error('Error in createCategory:', error);
            res.status(500).json({ message: 'Internal server error' });
        }
    }
};

const updateCategory = async (req, res) => {
    try {
        const { id } = req.params;
        const { name, description, is_active } = req.body;

        const result = await prisma.$transaction(async (prisma) => {
            const category = await prisma.category.update({
                where: { id: parseInt(id) },
                data: { name, description, is_active }
            });

            // If category is being deactivated, cascade to products and rates
            if (is_active === false) {
                const products = await prisma.product.findMany({
                    where: { category_id: parseInt(id) },
                    select: { id: true }
                });

                const productIds = products.map(p => p.id);

                if (productIds.length > 0) {
                    await prisma.product.updateMany({
                        where: { category_id: parseInt(id) },
                        data: { is_active: false }
                    });

                    await prisma.rateSheet.updateMany({
                        where: { product_id: { in: productIds } },
                        data: { is_current: false }
                    });
                }
            }

            return category;
        });

        res.status(200).json(result);
    } catch (error) {
        if (error.code === 'P2002') {
            res.status(400).json({ message: 'Category name already exists' });
        } else if (error.code === 'P2025') {
            res.status(404).json({ message: 'Category not found' });
        } else {
            logger.error('Error in updateCategory:', error);
            res.status(500).json({ message: 'Internal server error' });
        }
    }
};

const deleteCategory = async (req, res) => {
    try {
        const { id } = req.params;

        const result = await prisma.$transaction(async (prisma) => {
            const category = await prisma.category.update({
                where: { id: parseInt(id) },
                data: { is_active: false }
            });

            const products = await prisma.product.findMany({
                where: { category_id: parseInt(id) },
                select: { id: true }
            });

            const productIds = products.map(p => p.id);

            if (productIds.length > 0) {
                await prisma.product.updateMany({
                    where: { category_id: parseInt(id) },
                    data: { is_active: false }
                });

                await prisma.rateSheet.updateMany({
                    where: { product_id: { in: productIds } },
                    data: { is_current: false }
                });
            }

            return category;
        });

        res.status(200).json(result);
    } catch (error) {
        if (error.code === 'P2025') {
            res.status(404).json({ message: 'Category not found' });
        } else {
            logger.error('Error in deleteCategory:', error);
            res.status(500).json({ message: 'Internal server error' });
        }
    }
};

const updateCategoryOrder = async (req, res) => {
    try {
        const { categoryOrders } = req.body;

        if (!categoryOrders || !Array.isArray(categoryOrders)) {
            return res.status(400).json({ message: 'Invalid categoryOrders format' });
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
    } catch (error) {
        logger.error('Error in updateCategoryOrder:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

module.exports = {
    getCategories,
    createCategory,
    updateCategory,
    deleteCategory,
    updateCategoryOrder
};
