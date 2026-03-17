const { PrismaClient } = require('@prisma/client');
const logger = require('../config/logger');
const { SYSTEM_USER_ID, AUTO_LOCK_HOUR } = require('../utils/constants');

const prisma = new PrismaClient();

/**
 * Propagates opening stock for the day after lockDate.
 * Aggregates all users' night_stock for lockDate and writes the sum
 * as the next day's opening_stock in the system row (created_by = SYSTEM_USER_ID).
 * Called by both manual lock and auto-lock.
 */
const propagateOpeningStock = async (lockDate) => {
    const nextDay = new Date(lockDate);
    nextDay.setDate(nextDay.getDate() + 1);

    // Sum night_stock across all real user rows (counters) for the locked date.
    // Exclude the system row which always has night_stock=0.
    const aggregatedData = await prisma.dailyInventory.groupBy({
        by: ['product_id'],
        where: { date: lockDate, created_by: { not: SYSTEM_USER_ID } },
        _sum: { night_stock: true }
    });

    const aggregatedMap = {};
    aggregatedData.forEach(row => {
        aggregatedMap[row.product_id] = row._sum.night_stock ? parseFloat(row._sum.night_stock) : 0;
    });

    const products = await prisma.product.findMany({
        where: { is_active: true }
    });

    await prisma.$transaction(
        products.map(product => {
            const openingStock = aggregatedMap[product.id] ?? 0;
            return prisma.dailyInventory.upsert({
                where: {
                    product_id_date_created_by: {
                        product_id: product.id,
                        date: nextDay,
                        created_by: SYSTEM_USER_ID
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
                    created_by: SYSTEM_USER_ID
                }
            });
        })
    );
};

const getLockStatus = async (req, res) => {
    try {
        const { date } = req.params;
        const lockDate = new Date(date);

        // Get current time in India (Asia/Kolkata)
        const indiaTimeStr = new Intl.DateTimeFormat('en-US', {
            timeZone: 'Asia/Kolkata',
            year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', second: '2-digit',
            hour12: false
        }).format(new Date());

        // Parse: "MM/DD/YYYY, HH:mm:ss"
        const [mdy, hms] = indiaTimeStr.split(', ');
        const [month, day, year] = mdy.split('/');
        const [hour] = hms.split(':');

        const indiaTodayStr = `${year}-${month}-${day}`;
        const indiaHour = parseInt(hour);

        const isBeforeToday = date < indiaTodayStr;

        // Auto-lock if it's past AUTO_LOCK_HOUR in India and the date is in the past
        const shouldAutoLock = indiaHour >= AUTO_LOCK_HOUR && isBeforeToday;

        let lock = await prisma.inventoryLock.findUnique({
            where: { date: lockDate }
        });

        // Respect manual unlocks: only auto-lock if never locked or if it was a system lock
        const isManuallyUnlocked = lock && !lock.is_locked && lock.locked_by !== null;

        if (shouldAutoLock && (!lock || (!lock.is_locked && !isManuallyUnlocked))) {
            lock = await prisma.inventoryLock.upsert({
                where: { date: lockDate },
                update: {
                    is_locked: true,
                    locked_by: null, // System auto-lock
                    locked_at: new Date()
                },
                create: {
                    date: lockDate,
                    is_locked: true,
                    locked_by: null,
                    locked_at: new Date()
                }
            });

            await propagateOpeningStock(lockDate);
        }

        res.status(200).json({
            is_locked: lock?.is_locked || false,
            locked_by: lock?.locked_by,
            locked_at: lock?.locked_at,
            is_past_deadline: false,
            can_edit: !lock?.is_locked
        });
    } catch (error) {
        logger.error('Error in getLockStatus:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

const lockInventory = async (req, res) => {
    try {
        const { date } = req.params;
        const lockDate = new Date(date);
        const userId = req.userId;

        const lock = await prisma.inventoryLock.upsert({
            where: { date: lockDate },
            update: {
                is_locked: true,
                locked_by: userId,
                locked_at: new Date()
            },
            create: {
                date: lockDate,
                is_locked: true,
                locked_by: userId,
                locked_at: new Date()
            }
        });

        // Propagate opening stock: night_stock from locked day → opening_stock for next day
        await propagateOpeningStock(lockDate);

        res.status(200).json(lock);
    } catch (error) {
        logger.error('Error in lockInventory:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * Clears the next day's opening stock (resets to null) when a day is unlocked.
 * Opening stock will be correctly re-propagated when the admin re-locks.
 */
const clearNextDayOpeningStock = async (lockDate) => {
    const nextDay = new Date(lockDate);
    nextDay.setDate(nextDay.getDate() + 1);

    await prisma.dailyInventory.updateMany({
        where: { date: nextDay, created_by: SYSTEM_USER_ID },
        data: { opening_stock: null }
    });
};

const unlockInventory = async (req, res) => {
    try {
        const { date } = req.params;
        const lockDate = new Date(date);
        const userId = req.userId;

        const lock = await prisma.inventoryLock.upsert({
            where: { date: lockDate },
            update: {
                is_locked: false,
                locked_by: userId,
                locked_at: null
            },
            create: {
                date: lockDate,
                is_locked: false,
                locked_by: userId
            }
        });

        await clearNextDayOpeningStock(lockDate);

        res.status(200).json(lock);
    } catch (error) {
        logger.error('Error in unlockInventory:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

module.exports = {
    getLockStatus,
    lockInventory,
    unlockInventory
};
