const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function checkProductsWithoutRates() {
    try {
        console.log('🔍 Checking for products without rates...\n');

        const products = await prisma.product.findMany({
            where: { is_active: true },
            include: {
                rates: {
                    where: { is_current: true }
                },
                category: true
            }
        });

        const withoutRates = products.filter(p => p.rates.length === 0);

        if (withoutRates.length === 0) {
            console.log('✅ All active products have rates!');
        } else {
            console.log(`Found ${withoutRates.length} active products WITHOUT rates:`);
            withoutRates.forEach(p => {
                console.log(`  - ${p.name} (Category: ${p.category?.name || 'NONE'})`);
            });
        }

        // Also check: products with rates but no category
        const withRates = products.filter(p => p.rates.length > 0);
        const withRatesNoCategory = withRates.filter(p => !p.category);

        console.log(`\n📊 Summary:`);
        console.log(`  Total active products: ${products.length}`);
        console.log(`  Products with rates: ${withRates.length}`);
        console.log(`  Products without rates: ${withoutRates.length}`);
        console.log(`  Products with rates but no category: ${withRatesNoCategory.length}`);

    } catch (error) {
        console.error('❌ Error:', error);
        throw error;
    } finally {
        await prisma.$disconnect();
    }
}

checkProductsWithoutRates()
    .then(() => process.exit(0))
    .catch(() => process.exit(1));
