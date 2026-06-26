const prisma = require('../lib/prisma');
const logger = require('../config/logger');
const { createAuditLog, AUDIT_ACTIONS } = require('../utils/auditLog');
const { SYSTEM_USER_ID, DB_TRANSACTION_TIMEOUT_MS } = require('../utils/constants');
const { notifySlack, SLACK_EVENTS } = require('../utils/slack');

/**
 * Propagates opening stock for the day after lockDate.
 * Uses only the last-shift users' night_stock so that intermediate shift
 * hand-over stocks are not incorrectly summed into the day's opening stock.
 */
async function propagateOpeningStock(lockDate) {
    const nextDay = new Date(lockDate);
    nextDay.setDate(nextDay.getDate() + 1);

    // Find last shift to filter correctly
    const lastShift = await prisma.shift.findFirst({ where: { is_last_shift: true } });

    let whereClause = { date: lockDate, is_system_row: false };
    if (lastShift) {
        const lastShiftUsers = await prisma.user.findMany({
            where: { shift_id: lastShift.id },
            select: { id: true }
        });
        if (lastShiftUsers.length > 0) {
            whereClause.created_by = { in: lastShiftUsers.map(u => u.id) };
        }
    }

    const aggregatedData = await prisma.dailyInventory.groupBy({
        by: ['product_id'],
        where: whereClause,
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
    // System rows are marked with is_system_row = true; created_by = 1 satisfies
    // the FK constraint (super-admin always exists with id = 1).
    await prisma.$transaction(
        products.map(product => {
            const openingStock = aggregatedMap[product.id] ?? 0;
            return prisma.dailyInventory.upsert({
                where: {
                    product_id_date_created_by_is_system_row: {
                        product_id: product.id,
                        date: nextDay,
                        created_by: 1,
                        is_system_row: true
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
                    created_by: 1,
                    is_system_row: true
                }
            });
        }),
        { timeout: DB_TRANSACTION_TIMEOUT_MS }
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
        const lockedDates = [];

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

                await createAuditLog({
                    userId: SYSTEM_USER_ID,
                    action: AUDIT_ACTIONS.AUTO_LOCKED,
                    tableName: 'inventory_locks',
                    newValues: { date: entry.date.toISOString().split('T')[0], triggered_by: 'server_startup' }
                });

                const lockedDateStr = entry.date.toISOString().split('T')[0];
                logger.info(`Auto-lock: locked and propagated ${lockedDateStr}`);
                lockedDates.push(lockedDateStr);
                lockedCount++;
            }
        }

        logger.info(`Auto-lock done. Newly locked: ${lockedCount}, Already locked: ${alreadyLockedCount}`);

        if (lockedCount > 0) {
            await notifySlack(SLACK_EVENTS.AUTO_LOCKED, { dates: lockedDates, count: lockedCount });
        }

    } catch (error) {
        logger.error('Auto-lock error:', error);
        if (require.main === module) {
            await prisma.$disconnect();
            process.exit(1);
        }
    }
}

module.exports = { lockPreviousDates };

if (require.main === module) {
    lockPreviousDates();
}
