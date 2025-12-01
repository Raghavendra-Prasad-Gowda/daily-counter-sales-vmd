const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // 1. Get Users
    const admin = await prisma.user.findUnique({ where: { username: 'admin' } });
    const salesperson = await prisma.user.findUnique({ where: { username: 'salesperson' } });

    if (!admin || !salesperson) {
        console.error('Users not found');
        return;
    }

    // 2. Clear Inventory for today
    await prisma.dailyInventory.deleteMany({
        where: { date: today }
    });
    console.log('Cleared inventory for today');

    // 3. Salesperson adds inventory
    // Product 1 (Nandini HM)
    const product = await prisma.product.findFirst();

    await prisma.dailyInventory.create({
        data: {
            product_id: product.id,
            date: today,
            stock_5am: 10,
            created_by: salesperson.id
        }
    });
    console.log('Salesperson added 10');

    // 4. Admin adds inventory
    await prisma.dailyInventory.create({
        data: {
            product_id: product.id,
            date: today,
            stock_5am: 20,
            created_by: admin.id
        }
    });
    console.log('Admin added 20');

    // 5. Verify Isolation
    const salesEntry = await prisma.dailyInventory.findUnique({
        where: {
            product_id_date_created_by: {
                product_id: product.id,
                date: today,
                created_by: salesperson.id
            }
        }
    });
    console.log(`Salesperson sees: ${salesEntry.stock_5am} (Expected: 10)`);

    const adminEntry = await prisma.dailyInventory.findUnique({
        where: {
            product_id_date_created_by: {
                product_id: product.id,
                date: today,
                created_by: admin.id
            }
        }
    });
    console.log(`Admin sees: ${adminEntry.stock_5am} (Expected: 20)`);

    // 6. Verify Aggregation
    const aggregated = await prisma.dailyInventory.groupBy({
        by: ['product_id'],
        where: { date: today, product_id: product.id },
        _sum: { stock_5am: true }
    });
    console.log(`Aggregated Total: ${aggregated[0]._sum.stock_5am} (Expected: 30)`);
}

main()
    .catch(e => {
        console.error(e);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
