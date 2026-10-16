const prisma = require('../lib/prisma');
const asyncHandler = require('../middleware/asyncHandler');
const { AUTO_LOCK_HOUR, SYSTEM_USER_ID, DB_TRANSACTION_TIMEOUT_MS } = require('../utils/constants');
const { propagateOpeningStockFromLastShift } = require('./inventory.controller');
const { createAuditLog, AUDIT_ACTIONS } = require('../utils/auditLog');
const { notifySlack, SLACK_EVENTS } = require('../utils/slack');
const { parseDateParam } = require('../utils/validate');

const getLockStatus = asyncHandler(async (req, res) => {
    const { date } = req.params;
    const lockDate = parseDateParam(date);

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

            await propagateOpeningStockFromLastShift(lockDate, tx);

            await createAuditLog({
                userId: SYSTEM_USER_ID,
                action: AUDIT_ACTIONS.AUTO_LOCKED,
                tableName: 'inventory_locks',
                recordId: updatedLock.id,
                newValues: { date: date, locked_by: 'system' },
                tx
            });

            return updatedLock;
        }, { timeout: DB_TRANSACTION_TIMEOUT_MS });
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
    const lockDate = parseDateParam(date);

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

        await propagateOpeningStockFromLastShift(lockDate, tx);

        await createAuditLog({
            userId: req.user.id,
            action: AUDIT_ACTIONS.DAY_LOCKED,
            tableName: 'inventory_locks',
            recordId: updatedLock.id,
            newValues: { date },
            ipAddress: req.ip,
            tx
        });

        return updatedLock;
    }, { timeout: DB_TRANSACTION_TIMEOUT_MS });

    void notifySlack(SLACK_EVENTS.DAY_LOCKED, { date, userId: req.user.id });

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
    const lockDate = parseDateParam(date);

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

        await createAuditLog({
            userId: req.user.id,
            action: AUDIT_ACTIONS.DAY_UNLOCKED,
            tableName: 'inventory_locks',
            recordId: updatedLock.id,
            newValues: { date },
            ipAddress: req.ip,
            tx
        });

        return updatedLock;
    }, { timeout: DB_TRANSACTION_TIMEOUT_MS });

    void notifySlack(SLACK_EVENTS.DAY_UNLOCKED, { date, userId: req.user.id });

    res.status(200).json(lock);
});

module.exports = {
    getLockStatus,
    lockInventory,
    unlockInventory
};
