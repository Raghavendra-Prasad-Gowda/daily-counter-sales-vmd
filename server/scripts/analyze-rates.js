const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function analyzeRateMismatch() {
    try {
        // Get all current rates
        const allRates = await prisma.rateSheet.findMany({
            where: { is_current: true }
        });

        // Get all products (active and inactive)
        const allProducts = await prisma.product.findMany();
        const activeProducts = allProducts.filter(p => p.is_active);
        const inactiveProducts = allProducts.filter(p => !p.is_active);

        console.log('📊 Database Analysis:');
        console.log('  Total current rates:', allRates.length);
        console.log('  Total products:', allProducts.length);
        console.log('    - Active:', activeProducts.length);
        console.log('    - Inactive:', inactiveProducts.length);

        // Find which rates belong to inactive products
        const inactiveProductIds = inactiveProducts.map(p => p.id);
        const ratesForInactive = allRates.filter(r => inactiveProductIds.includes(r.product_id));

        console.log('\n🔍 Rates for INACTIVE products:', ratesForInactive.length);

        // Get full product details for these rates
        for (const rate of ratesForInactive) {
            const product = inactiveProducts.find(p => p.id === rate.product_id);
            console.log(`  - ${product.name} (ID: ${product.id}, Cat ID: ${product.category_id || 'NONE'})`);
        }

        console.log('\n💡 Solution: These rates should be marked as not current');

    } catch (error) {
        console.error('❌ Error:', error);
    } finally {
        await prisma.$disconnect();
    }
}

analyzeRateMismatch();
