const { PrismaClient } = require('@prisma/client');

// Production database
const prodPrisma = new PrismaClient({
    datasources: {
        db: {
            url: process.env.PROD_DATABASE_URL
        }
    }
});

// Local database
const localPrisma = new PrismaClient({
    datasources: {
        db: {
            url: process.env.DATABASE_URL
        }
    }
});

async function syncProductionToLocal() {
    try {
        console.log('🚀 Starting production to local sync...\n');

        // ============================================
        // STEP 1: Clear local data (in correct order for foreign keys)
        // ============================================
        console.log('🗑️  Clearing local data...');

        await localPrisma.dailyInventory.deleteMany({});
        console.log('   ✓ Cleared daily_inventory');

        await localPrisma.rateSheet.deleteMany({});
        console.log('   ✓ Cleared rate_sheet');

        await localPrisma.product.deleteMany({});
        console.log('   ✓ Cleared products');

        await localPrisma.category.deleteMany({});
        console.log('   ✓ Cleared categories\n');

        // ============================================
        // STEP 2: Export from production
        // ============================================
        console.log('📥 Fetching production data...');

        const prodCategories = await prodPrisma.category.findMany({
            orderBy: { display_order: 'asc' }
        });
        console.log(`   ✓ Found ${prodCategories.length} categories`);

        const prodProducts = await prodPrisma.product.findMany({
            orderBy: [
                { category_id: 'asc' },
                { display_order: 'asc' }
            ]
        });
        console.log(`   ✓ Found ${prodProducts.length} products`);

        const prodRates = await prodPrisma.rateSheet.findMany({
            where: { is_current: true }
        });
        console.log(`   ✓ Found ${prodRates.length} current rates\n`);

        // ============================================
        // STEP 3: Import to local
        // ============================================
        console.log('📤 Importing to local database...');

        // Import categories
        console.log('\n📁 Importing categories...');
        const categoryIdMap = new Map();
        for (const cat of prodCategories) {
            const { id, created_at, updated_at, ...data } = cat;
            const newCat = await localPrisma.category.create({ data });
            categoryIdMap.set(id, newCat.id);
            console.log(`   ✓ ${cat.name} (${id} → ${newCat.id})`);
        }

        // Import products
        console.log('\n📦 Importing products...');
        const productIdMap = new Map();
        for (const prod of prodProducts) {
            const { id, created_at, updated_at, category_id, ...data } = prod;
            const newProd = await localPrisma.product.create({
                data: {
                    ...data,
                    category_id: category_id ? categoryIdMap.get(category_id) : null
                }
            });
            productIdMap.set(id, newProd.id);
            console.log(`   ✓ ${prod.name} (${id} → ${newProd.id})`);
        }

        // Import rates
        console.log('\n💰 Importing rates...');
        for (const rate of prodRates) {
            const { id, created_at, product_id, ...data } = rate;
            await localPrisma.rateSheet.create({
                data: {
                    ...data,
                    product_id: productIdMap.get(product_id)
                }
            });
            console.log(`   ✓ Rate for product ID ${product_id} → ${productIdMap.get(product_id)}`);
        }

        // ============================================
        // Summary
        // ============================================
        console.log('\n✅ Sync completed successfully!');
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        console.log(`📊 Summary:`);
        console.log(`   Categories: ${prodCategories.length}`);
        console.log(`   Products: ${prodProducts.length}`);
        console.log(`   Rates: ${prodRates.length}`);
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

    } catch (error) {
        console.error('❌ Sync failed:', error);
        throw error;
    } finally {
        await prodPrisma.$disconnect();
        await localPrisma.$disconnect();
    }
}

syncProductionToLocal()
    .then(() => {
        console.log('🎉 All done! Your local database now matches production.\n');
        process.exit(0);
    })
    .catch((error) => {
        console.error('Script failed:', error);
        process.exit(1);
    });
