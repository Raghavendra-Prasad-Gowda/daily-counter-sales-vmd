const prisma = require('../lib/prisma');
const { auditedTransaction } = require('../utils/auditLine');
const asyncHandler = require('../middleware/asyncHandler');
const { DB_TRANSACTION_TIMEOUT_MS } = require('../utils/constants');
const { propagateOpeningStockFromLastShift } = require('./inventory.controller');
const { createAuditLog, AUDIT_ACTIONS } = require('../utils/auditLog');
const { notifySlack, SLACK_EVENTS } = require('../utils/slack');
const { parseDateParam } = require('../utils/validate');
const { autoLockDate } = require('../services/autoLockService');

const getLockStatus = asyncHandler(async (req, res) => {
    const { date } = req.params;
    parseDateParam(date);

    const { lock } = await autoLockDate(date);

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
    const lock = await auditedTransaction(async (tx) => {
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
    const lock = await auditedTransaction(async (tx) => {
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
