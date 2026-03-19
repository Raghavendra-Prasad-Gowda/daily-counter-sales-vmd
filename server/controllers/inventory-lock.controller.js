const prisma = require('../lib/prisma');
const asyncHandler = require('../middleware/asyncHandler');
const { SYSTEM_USER_ID, AUTO_LOCK_HOUR } = require('../utils/constants');

/**
 * Propagates opening stock for the day after lockDate.
 * Aggregates all users' night_stock for lockDate and writes the sum
 * as the next day's opening_stock in the system row (created_by = SYSTEM_USER_ID).
 *
 * Accepts an optional Prisma transaction client (tx). When provided, all
 * queries run inside the caller's transaction so the lock upsert and the
 * stock propagation are atomic — a crash between the two can never leave
 * the lock set with no opening stock written.
 */
const propagateOpeningStock = async (lockDate, tx = prisma) => {
    const nextDay = new Date(lockDate);
    nextDay.setDate(nextDay.getDate() + 1);

    // Sum night_stock across all real user rows (counters) for the locked date.
    // Exclude the system row which always has night_stock=0.
    const aggregatedData = await tx.dailyInventory.groupBy({
        by: ['product_id'],
        where: { date: lockDate, is_system_row: false },
        _sum: { night_stock: true }
    });

    const aggregatedMap = {};
    aggregatedData.forEach(row => {
        aggregatedMap[row.product_id] = row._sum.night_stock ? parseFloat(row._sum.night_stock) : 0;
    });

    const products = await tx.product.findMany({
        where: { is_active: true }
    });

    await Promise.all(
        products.map(product => {
            const openingStock = aggregatedMap[product.id] ?? 0;
            return tx.dailyInventory.upsert({
                where: {
                    product_id_date_created_by_is_system_row: {
                        product_id: product.id,
                        date: nextDay,
                        created_by: SYSTEM_USER_ID,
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
                    created_by: SYSTEM_USER_ID,
                    is_system_row: true
                }
            });
        })
    );
};

const getLockStatus = asyncHandler(async (req, res) => {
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
        // Lock upsert and stock propagation are a single atomic operation so a
        // server crash between the two can never leave the day locked but with
        // no opening stock written for the next day.
        lock = await prisma.$transaction(async (tx) => {
            const updatedLock = await tx.inventoryLock.upsert({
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

            await propagateOpeningStock(lockDate, tx);
            return updatedLock;
        });
    }

    res.status(200).json({
        is_locked: lock?.is_locked || false,
        locked_by: lock?.locked_by,
        locked_at: lock?.locked_at,
        is_past_deadline: false,
        can_edit: !lock?.is_locked
    });
});

const lockInventory = asyncHandler(async (req, res) => {
    const { date } = req.params;
    const lockDate = new Date(date);

    // Lock upsert and stock propagation are a single atomic operation so a
    // server crash between the two can never leave the day locked but with
    // no opening stock written for the next day.
    const lock = await prisma.$transaction(async (tx) => {
        const updatedLock = await tx.inventoryLock.upsert({
            where: { date: lockDate },
            update: {
                is_locked: true,
                locked_by: req.user.id,
                locked_at: new Date()
            },
            create: {
                date: lockDate,
                is_locked: true,
                locked_by: req.user.id,
                locked_at: new Date()
            }
        });

        await propagateOpeningStock(lockDate, tx);
        return updatedLock;
    });

    res.status(200).json(lock);
});

/**
 * Clears the next day's opening stock (resets to null) when a day is unlocked.
 * Opening stock will be correctly re-propagated when the admin re-locks.
 *
 * Accepts an optional Prisma transaction client (tx). When provided, the clear
 * runs inside the caller's transaction — atomic with the unlock upsert.
 */
const clearNextDayOpeningStock = async (lockDate, tx = prisma) => {
    const nextDay = new Date(lockDate);
    nextDay.setDate(nextDay.getDate() + 1);

    await tx.dailyInventory.updateMany({
        where: { date: nextDay, is_system_row: true },
        data: { opening_stock: null }
    });
};

const unlockInventory = asyncHandler(async (req, res) => {
    const { date } = req.params;
    const lockDate = new Date(date);

    // Unlock upsert and clearing next day's opening stock are a single atomic
    // operation — a server crash between the two can never leave the day
    // unlocked while stale opening stock remains for the next day.
    const lock = await prisma.$transaction(async (tx) => {
        const updatedLock = await tx.inventoryLock.upsert({
            where: { date: lockDate },
            update: {
                is_locked: false,
                locked_by: req.user.id,
                locked_at: null
            },
            create: {
                date: lockDate,
                is_locked: false,
                locked_by: req.user.id
            }
        });

        await clearNextDayOpeningStock(lockDate, tx);
        return updatedLock;
    });

    res.status(200).json(lock);
});

module.exports = {
    getLockStatus,
    lockInventory,
    unlockInventory
};
