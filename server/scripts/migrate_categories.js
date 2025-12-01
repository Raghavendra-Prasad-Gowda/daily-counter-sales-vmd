const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
    console.log('Starting category migration...');

    // 1. Get all unique categories from products
    const products = await prisma.product.findMany({
        where: { category: { not: null } }
    });

    const uniqueCategories = [...new Set(products.map(p => p.category).filter(Boolean))];
    console.log('Found categories:', uniqueCategories);

    // 2. Create Category records
    const categoryMap = {};
    for (const categoryName of uniqueCategories) {
        const category = await prisma.category.upsert({
            where: { name: categoryName },
            update: {},
            create: {
                name: categoryName,
                description: `${categoryName} products`,
                is_active: true
            }
        });
        categoryMap[categoryName] = category.id;
        console.log(`Created/found category: ${categoryName} (ID: ${category.id})`);
    }

    // 3. Update products with category_id
    for (const product of products) {
        if (product.category && categoryMap[product.category]) {
            await prisma.$executeRaw`
                UPDATE products 
                SET category_id = ${categoryMap[product.category]}
                WHERE id = ${product.id}
            `;
            console.log(`Updated product ${product.name} with category_id ${categoryMap[product.category]}`);
        }
    }

    console.log('Migration completed successfully!');
}

main()
    .catch(e => {
        console.error(e);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
