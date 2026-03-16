const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

/**
 * Shared helper — propagates opening stock for the day after lockDate.
 * Aggregates all users' night_stock for lockDate and writes the sum
 * as the next day's opening_stock in the system row (created_by = 1).
 * Called by both manual lock and auto-lock.
 */
const propagateOpeningStock = async (lockDate) => {
    const nextDay = new Date(lockDate);
    nextDay.setDate(nextDay.getDate() + 1);

    // Sum night_stock across all real user rows (counters) for the locked date.
    // Exclude the system row (created_by=1) which always has night_stock=0 and
    // must never be counted as a real counter's stock.
    const aggregatedData = await prisma.dailyInventory.groupBy({
        by: ['product_id'],
        where: { date: lockDate, created_by: { not: 1 } },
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

        // Check if the requested date is before today in India
        const isBeforeToday = date < indiaTodayStr;

        // Auto-lock logic: If it's past 1 AM India time and the date is yesterday or earlier
        const shouldAutoLock = indiaHour >= 1 && isBeforeToday;

        let lock = await prisma.inventoryLock.findUnique({
            where: { date: lockDate }
        });

        // Trigger Auto-lock if:
        // 1. We are past the auto-lock time (1 AM of the next day)
        // 2. AND (the lock doesn't exist OR it exists but is currently UNLOCKED)
        // 3. AND (it wasn't manually unlocked by an admin - we check if locked_by is null or if we want a stricter rule)
        // For now, let's keep it simple: if it's a past date and it's open, lock it.
        // If an admin manually unlocks it, it will stay open until they re-lock it or until the NEXT check?
        // Actually, to respect manual unlock, we only auto-lock if locked_at is null (never locked) 
        // or if it was a system lock previously.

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
                    locked_by: null, // System auto-lock
                    locked_at: new Date()
                }
            });

            // Propagate opening stock on auto-lock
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
        res.status(500).json({ message: error.message });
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
        res.status(500).json({ message: error.message });
    }
};

/**
 * Clears the next day's opening stock (resets to null) when a day is unlocked.
 * This prevents stale opening stock being shown while sales users
 * are correcting their night_stock values between an unlock and re-lock.
 * Opening stock will be correctly re-propagated when the admin re-locks.
 */
const clearNextDayOpeningStock = async (lockDate) => {
    const nextDay = new Date(lockDate);
    nextDay.setDate(nextDay.getDate() + 1);

    // Reset opening_stock to null on all system rows for that next day
    await prisma.dailyInventory.updateMany({
        where: { date: nextDay, created_by: 1 },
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
                locked_by: userId, // Track manual unlock
                locked_at: null
            },
            create: {
                date: lockDate,
                is_locked: false,
                locked_by: userId
            }
        });

        // Clear the next day's opening stock so it doesn't show stale values.
        // It will be correctly re-propagated when the admin re-locks.
        await clearNextDayOpeningStock(lockDate);

        res.status(200).json(lock);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

module.exports = {
    getLockStatus,
    lockInventory,
    unlockInventory
};
