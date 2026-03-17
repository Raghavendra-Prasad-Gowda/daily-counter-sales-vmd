const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const logger = require('../config/logger');

/**
 * Propagates opening stock for the day after lockDate.
 * Aggregates all real users' night_stock for lockDate and writes the sum
 * as the next day's opening_stock in the system row (created_by = 1).
 */
async function propagateOpeningStock(lockDate) {
    const nextDay = new Date(lockDate);
    nextDay.setDate(nextDay.getDate() + 1);

    // Sum night_stock across all real user rows (counters) for the locked date.
    // Exclude the system row (created_by=1) which always has night_stock=0.
    const aggregatedData = await prisma.dailyInventory.groupBy({
        by: ['product_id'],
        where: { date: lockDate, created_by: { not: 1 } },
        _sum: { night_stock: true }
    });

    const aggregatedMap = {};
    aggregatedData.forEach(row => {
        aggregatedMap[row.product_id] = row._sum.night_stock ? parseFloat(row._sum.night_stock) : 0;
    });

    // Get all active products to ensure we propagate zeroes for products without entries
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

/**
 * Locks all past dates that have inventory entries but are not yet locked.
 * Safe to call multiple times — skips already-locked dates.
 * Called at server startup to catch any dates missed by the on-demand auto-lock.
 */
async function lockPreviousDates() {
    try {
        logger.info('Auto-lock: checking for unlocked past dates...');

        // Get current time in India timezone
        const now = new Date();
        const indiaTimeString = now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' });
        const indiaTime = new Date(indiaTimeString);
        const indiaHour = indiaTime.getHours();

        // Get today's date in India timezone
        const indiaTodayString = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
        const indiaToday = new Date(indiaTodayString);

        // Only run after 1 AM India time — before that, yesterday's data may still be entered
        if (indiaHour < 1) {
            logger.info('Auto-lock: skipping, before 1 AM India time.');
            return;
        }

        // Get all distinct dates in the inventory table
        const inventoryDates = await prisma.dailyInventory.findMany({
            select: { date: true },
            distinct: ['date']
        });

        let lockedCount = 0;
        let alreadyLockedCount = 0;

        for (const entry of inventoryDates) {
            const entryDate = new Date(entry.date);
            const isBeforeToday = entryDate < indiaToday;

            if (!isBeforeToday) continue;

            const existingLock = await prisma.inventoryLock.findUnique({
                where: { date: entryDate }
            });

            if (existingLock && existingLock.is_locked) {
                alreadyLockedCount++;
            } else {
                // Skip dates that were manually unlocked by an admin
                const isManuallyUnlocked = existingLock && !existingLock.is_locked && existingLock.locked_by !== null;
                if (isManuallyUnlocked) continue;

                await prisma.inventoryLock.upsert({
                    where: { date: entryDate },
                    update: {
                        is_locked: true,
                        locked_by: null,
                        locked_at: new Date()
                    },
                    create: {
                        date: entryDate,
                        is_locked: true,
                        locked_by: null,
                        locked_at: new Date()
                    }
                });

                await propagateOpeningStock(entryDate);
                logger.info(`Auto-lock: locked and propagated ${entry.date.toISOString().split('T')[0]}`);
                lockedCount++;
            }
        }

        logger.info(`Auto-lock done. Newly locked: ${lockedCount}, Already locked: ${alreadyLockedCount}`);

    } catch (error) {
        logger.error('Auto-lock error:', error);
        if (require.main === module) process.exit(1);
    } finally {
        if (require.main === module) {
            await prisma.$disconnect();
        }
    }
}

module.exports = { lockPreviousDates };

if (require.main === module) {
    lockPreviousDates();
}
