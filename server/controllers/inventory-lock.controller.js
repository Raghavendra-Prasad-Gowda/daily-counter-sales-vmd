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

    // Sum night_stock across ALL users (counters) for the locked date
    const aggregated = await prisma.dailyInventory.groupBy({
        by: ['product_id'],
        where: { date: lockDate },
        _sum: { night_stock: true }
    });

    if (aggregated.length > 0) {
        // Upsert opening_stock for next day for each product.
        // We use created_by = 1 (system/default) since opening_stock is a shared value.
        await prisma.$transaction(
            aggregated.map(row => {
                const openingStock = row._sum.night_stock ? parseFloat(row._sum.night_stock) : 0;
                return prisma.dailyInventory.upsert({
                    where: {
                        product_id_date_created_by: {
                            product_id: row.product_id,
                            date: nextDay,
                            created_by: 1
                        }
                    },
                    update: { opening_stock: openingStock },
                    create: {
                        product_id: row.product_id,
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
    }
};

const getLockStatus = async (req, res) => {
    try {
        const { date } = req.params;
        const lockDate = new Date(date);

        // Get current time in India timezone
        const now = new Date();
        const indiaTimeString = now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' });
        const indiaTime = new Date(indiaTimeString);
        const indiaHour = indiaTime.getHours();

        // Get today's date in India timezone
        const indiaTodayString = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
        const indiaToday = new Date(indiaTodayString);

        // Check if the requested date is before today
        const requestedDate = new Date(date);
        const isBeforeToday = requestedDate < indiaToday;

        // Auto-lock logic: If it's past 1 AM India time and the date is yesterday or earlier
        const shouldAutoLock = indiaHour >= 1 && isBeforeToday;

        let lock = await prisma.inventoryLock.findUnique({
            where: { date: lockDate }
        });

        // Auto-lock ONLY if no lock record exists (User never touched it).
        // This handles the "Admin forgot" case while respecting manual unlocks.
        if (shouldAutoLock && !lock) {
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

            // Propagate opening stock on auto-lock (same as manual lock)
            await propagateOpeningStock(lockDate);
        }

        // Check if date is past (after 11:59 PM) - DISABLED as per user request
        const isPastDeadline = false;

        res.status(200).json({
            is_locked: lock?.is_locked || false,
            locked_by: lock?.locked_by,
            locked_at: lock?.locked_at,
            is_past_deadline: isPastDeadline,
            can_edit: !lock?.is_locked // Strict locking: nobody can edit if locked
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

        const lock = await prisma.inventoryLock.upsert({
            where: { date: lockDate },
            update: {
                is_locked: false,
                locked_by: null,
                locked_at: null
            },
            create: {
                date: lockDate,
                is_locked: false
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
