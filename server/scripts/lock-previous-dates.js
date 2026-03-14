/**
 * Shared helper — propagates opening stock for the day after lockDate.
 * Aggregates all users' night_stock for lockDate and writes the sum
 * as the next day's opening_stock in the system row (created_by = 1).
 */
async function propagateOpeningStock(lockDate) {
    const nextDay = new Date(lockDate);
    nextDay.setDate(nextDay.getDate() + 1);

    // Sum night_stock across ALL users (counters) for the locked date
    const aggregatedData = await prisma.dailyInventory.groupBy({
        by: ['product_id'],
        where: { date: lockDate },
        _sum: { night_stock: true }
    });

    const aggregatedMap = {};
    aggregatedData.forEach(row => {
        aggregatedMap[row.product_id] = row._sum.night_stock ? parseFloat(row._sum.night_stock) : 0;
    });

    // Get all active products to ensure we propagate zeroes correctly for products without entries
    const products = await prisma.product.findMany({
        where: { is_active: true }
    });

    // Upsert opening_stock for next day for each active product.
    // We use created_by = 1 (system/default) since opening_stock is a shared value.
    await prisma.$transaction(
        products.map(product => {
            const openingStock = aggregatedMap[product.id] ?? 0;
            return prisma.dailyInventory.upsert({
                where: {
                    product_id_date_created_by: {
                        product_id: product.id,
                        date: nextDay,
                        created_by: 1
                    }
                },
                update: {
                    opening_stock: openingStock,
                    updated_at: new Date()
                },
                create: {
                    product_id: product.id,
                    date: nextDay,
                    opening_stock: openingStock,
                    stock_5am: 0,
                    stock_12pm: 0,
                    stock_3pm: 0,
                    route_return: 0,
                    night_stock: 0,
                    total_stock: 0,
                    remaining: 0,
                    created_by: 1
                }
            });
        })
    );
    logger.info(`Propagated opening stock to ${nextDay.toISOString().split('T')[0]}`);
}

async function lockPreviousDates() {
    try {
        logger.info('Starting to lock previous dates...');

        // Get current time in India timezone
        const now = new Date();
        const indiaTimeString = now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' });
        const indiaTime = new Date(indiaTimeString);
        const indiaHour = indiaTime.getHours();

        logger.info(`Current India time: ${indiaTimeString}, Hour: ${indiaHour}`);

        // Get today's date in India timezone
        const indiaTodayString = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
        const indiaToday = new Date(indiaTodayString);

        // Get all inventory entries to find dates that need locking
        const inventoryDates = await prisma.dailyInventory.findMany({
            select: { date: true },
            distinct: ['date']
        });

        let lockedCount = 0;
        let alreadyLockedCount = 0;

        for (const entry of inventoryDates) {
            const entryDate = new Date(entry.date);
            const isBeforeToday = entryDate < indiaToday;

            // Auto-lock if date is before today and it's past 1 AM
            const shouldLock = isBeforeToday && indiaHour >= 1;

            if (shouldLock) {
                const existingLock = await prisma.inventoryLock.findUnique({
                    where: { date: entryDate }
                });

                if (existingLock && existingLock.is_locked) {
                    alreadyLockedCount++;
                } else {
                    await prisma.inventoryLock.upsert({
                        where: { date: entryDate },
                        update: {
                            is_locked: true,
                            locked_by: null, // System auto-lock
                            locked_at: new Date()
                        },
                        create: {
                            date: entryDate,
                            is_locked: true,
                            locked_by: null, // System auto-lock
                            locked_at: new Date()
                        }
                    });
                    
                    // CRITICAL FIX: Propagate stock to next day
                    await propagateOpeningStock(entryDate);
                    
                    logger.info(`Locked and propagated date: ${entry.date.toISOString().split('T')[0]}`);
                    lockedCount++;
                }
            }
        }

        logger.info(`Done. Newly locked: ${lockedCount}, Already locked: ${alreadyLockedCount}`);

    } catch (error) {
        logger.error('Error locking previous dates:', error);
        // Don't exit process here if called as a function, but fine for standalone script
        if (require.main === module) process.exit(1);
    } finally {
        await prisma.$disconnect();
    }
}

if (require.main === module) {
    lockPreviousDates();
}

