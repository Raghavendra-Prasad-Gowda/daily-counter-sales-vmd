const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function initializeDisplayOrder() {
    console.log('Initializing display_order for categories and products...');

    try {
        // Get all categories
        const categories = await prisma.category.findMany({
            orderBy: { name: 'asc' }
        });

        // Update category display orders
        for (let i = 0; i < categories.length; i++) {
            await prisma.category.update({
                where: { id: categories[i].id },
                data: { display_order: i }
            });
        }
        console.log(`✓ Updated ${categories.length} categories with display_order`);

        // Get all products grouped by category
        const products = await prisma.product.findMany({
            orderBy: { name: 'asc' },
            include: { category: true }
        });

        // Group products by category
        const productsByCategory = {};
        products.forEach(product => {
            const categoryId = product.category_id || 'null';
            if (!productsByCategory[categoryId]) {
                productsByCategory[categoryId] = [];
            }
            productsByCategory[categoryId].push(product);
        });

        // Update product display orders within each category
        let totalUpdated = 0;
        for (const categoryId in productsByCategory) {
            const categoryProducts = productsByCategory[categoryId];
            for (let i = 0; i < categoryProducts.length; i++) {
                await prisma.product.update({
                    where: { id: categoryProducts[i].id },
                    data: { display_order: i }
                });
                totalUpdated++;
            }
        }
        console.log(`✓ Updated ${totalUpdated} products with display_order`);

        console.log('✓ Display order initialization complete!');
    } catch (error) {
        console.error('Error initializing display order:', error);
    } finally {
        await prisma.$disconnect();
    }
}

initializeDisplayOrder();
