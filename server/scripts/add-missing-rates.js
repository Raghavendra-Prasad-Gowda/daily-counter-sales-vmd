const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function addMissingRates() {
    try {
        console.log('🔍 Checking for products without rates...');

        // Get all active products
        const products = await prisma.product.findMany({
            where: { is_active: true },
            include: {
                rates: {
                    where: { is_current: true }
                }
            }
        });

        // Find products without current rates
        const productsWithoutRates = products.filter(p => p.rates.length === 0);

        if (productsWithoutRates.length === 0) {
            console.log('✅ All products already have rates!');
            return;
        }

        console.log(`📝 Found ${productsWithoutRates.length} products without rates:`);
        productsWithoutRates.forEach(p => {
            console.log(`   - ${p.name} (ID: ${p.id})`);
        });

        // Create default rates for products without them
        console.log('\n💾 Creating default rates...');

        for (const product of productsWithoutRates) {
            await prisma.rateSheet.create({
                data: {
                    product_id: product.id,
                    purchase_price: '0.00',
                    selling_price: '0.00',
                    effective_date: new Date(),
                    is_current: true
                }
            });
            console.log(`   ✓ Added rate for: ${product.name}`);
        }

        console.log(`\n✅ Successfully added ${productsWithoutRates.length} default rates!`);
        console.log('💡 Reminder: Update these rates in the Rate Sheet page to set actual prices.');

    } catch (error) {
        console.error('❌ Error adding missing rates:', error);
        throw error;
    } finally {
        await prisma.$disconnect();
    }
}

addMissingRates()
    .then(() => {
        console.log('\n🎉 Script completed successfully!');
        process.exit(0);
    })
    .catch((error) => {
        console.error('Script failed:', error);
        process.exit(1);
    });
