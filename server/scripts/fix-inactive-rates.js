const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function fixInactiveProductRates() {
    try {
        console.log('🔧 Fixing rates for inactive products...\n');

        // Get all inactive products
        const inactiveProducts = await prisma.product.findMany({
            where: { is_active: false }
        });

        const inactiveIds = inactiveProducts.map(p => p.id);

        console.log(`Found ${inactiveProducts.length} inactive products`);

        // Mark their rates as not current
        const result = await prisma.rateSheet.updateMany({
            where: {
                product_id: { in: inactiveIds },
                is_current: true
            },
            data: {
                is_current: false
            }
        });

        console.log(`\n✅ Updated ${result.count} rates to not current`);
        console.log('💡 These rates will no longer appear in the Rate Sheet');

        // Verification
        const remainingRates = await prisma.rateSheet.count({
            where: { is_current: true }
        });

        console.log(`\n📊 Remaining current rates: ${remainingRates}`);

    } catch (error) {
        console.error('❌ Error:', error);
        throw error;
    } finally {
        await prisma.$disconnect();
    }
}

fixInactiveProductRates()
    .then(() => process.exit(0))
    .catch(() => process.exit(1));
