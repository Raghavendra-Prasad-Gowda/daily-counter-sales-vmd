const { PrismaClient } = require('@prisma/client');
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
                _count: {
                    select: { products: true }
                }
            }
        });
        res.status(200).json(categories);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

const createCategory = async (req, res) => {
    try {
        const { name, description } = req.body;

        // Get the highest display_order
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
            res.status(500).json({ message: error.message });
        }
    }
};

const updateCategory = async (req, res) => {
    try {
        const { id } = req.params;
        const { name, description, is_active } = req.body;
        const category = await prisma.category.update({
            where: { id: parseInt(id) },
            data: {
                name,
                description,
                is_active
            }
        });
        res.status(200).json(category);
    } catch (error) {
        if (error.code === 'P2002') {
            res.status(400).json({ message: 'Category name already exists' });
        } else if (error.code === 'P2025') {
            res.status(404).json({ message: 'Category not found' });
        } else {
            res.status(500).json({ message: error.message });
        }
    }
};

const deleteCategory = async (req, res) => {
    try {
        const { id } = req.params;
        // Soft delete
        const category = await prisma.category.update({
            where: { id: parseInt(id) },
            data: { is_active: false }
        });
        res.status(200).json(category);
    } catch (error) {
        if (error.code === 'P2025') {
            res.status(404).json({ message: 'Category not found' });
        } else {
            res.status(500).json({ message: error.message });
        }
    }
};

const updateCategoryOrder = async (req, res) => {
    try {
        const { categoryOrders } = req.body; // Array of {id, display_order}



        if (!categoryOrders || !Array.isArray(categoryOrders)) {
            return res.status(400).json({ message: 'Invalid categoryOrders format' });
        }

        // Update all categories in a transaction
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
        console.error('Error updating category order:', error);
        res.status(500).json({ message: error.message });
    }
};

module.exports = {
    getCategories,
    createCategory,
    updateCategory,
    deleteCategory,
    updateCategoryOrder
};
