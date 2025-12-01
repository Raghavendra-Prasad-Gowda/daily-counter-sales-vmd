const { PrismaClient } = require('@prisma/client');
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
            orderBy: { name: 'asc' }
        });
        res.status(200).json(products);
    } catch (error) {
        res.status(500).json({ message: error.message });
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
        res.status(500).json({ message: error.message });
    }
};

const createProduct = async (req, res) => {
    try {
        const { name, category_id, type, unit } = req.body;

        const product = await prisma.product.create({
            data: {
                name,
                category_id: category_id ? parseInt(category_id) : null,
                type,
                unit
            },
            include: { category: true }
        });

        res.status(201).json(product);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

const updateProduct = async (req, res) => {
    try {
        const { id } = req.params;
        const { name, category_id, type, unit, is_active } = req.body;

        const product = await prisma.product.update({
            where: { id: parseInt(id) },
            data: {
                name,
                category_id: category_id ? parseInt(category_id) : null,
                type,
                unit,
                is_active
            },
            include: { category: true }
        });

        res.status(200).json(product);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

const deleteProduct = async (req, res) => {
    try {
        const { id } = req.params;
        // Soft delete
        await prisma.product.update({
            where: { id: parseInt(id) },
            data: { is_active: false }
        });

        res.status(200).json({ message: 'Product archived successfully' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

module.exports = {
    getAllProducts,
    getProductById,
    createProduct,
    updateProduct,
    deleteProduct
};
