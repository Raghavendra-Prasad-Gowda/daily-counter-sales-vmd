/**
 * autoLockService.js — The one rule for closing past days.
 *
 * At AUTO_LOCK_HOUR (1 AM India time) every earlier day is closed for salespersons: the day is locked,
 * opening stock is carried forward, and every shift's stock and customer credit are locked, whether or not
 * anyone submitted. An admin can unlock; that unlock lasts until the next 1 AM and then closes again.
 * Applied on demand (before any salesperson write and on lock-status reads), at startup and once a day.
 */

const { auditedTransaction } = require('../utils/auditLine');
const prisma = require('../lib/prisma');
const { AUTO_LOCK_HOUR, SYSTEM_USER_ID, DB_TRANSACTION_TIMEOUT_MS } = require('../utils/constants');
const { createAuditLog, AUDIT_ACTIONS } = require('../utils/auditLog');

const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;
const IST_OFFSET_MS = 5.5 * HOUR_MS;

/** The latest 1 AM India time: `at` is that instant, and every date before `day` (YYYY-MM-DD) is due. */
const lastCutoff = () => {
    const shifted = Date.now() + IST_OFFSET_MS - AUTO_LOCK_HOUR * HOUR_MS;
    const dayStart = Math.floor(shifted / DAY_MS) * DAY_MS;
    return { at: new Date(dayStart + AUTO_LOCK_HOUR * HOUR_MS - IST_OFFSET_MS), day: new Date(dayStart).toISOString().slice(0, 10) };
};

/** True when a lock row was last touched before the latest cutoff, so an unlock on it has expired. */
const isStale = (row, cutoff) => !row.updated_at || new Date(row.updated_at) < cutoff.at;

const applyAutoLock = async (date, triggeredBy) => {
    const cutoff = lastCutoff();
    const day = new Date(`${date}T00:00:00.000Z`);
    const dayLock = await prisma.inventoryLock.findUnique({ where: { date: day } });
    if (date >= cutoff.day) return { lock: dayLock, changed: false };

    const lockDay = !dayLock || (!dayLock.is_locked && isStale(dayLock, cutoff));
    const [shifts, rows] = await Promise.all([
        prisma.shift.findMany({ select: { id: true, name: true } }),
        prisma.shiftLock.findMany({ where: { date: day } })
    ]);
    // Rows that exist are closed again once their unlock expires; missing rows are created when the day is locked.
    const shiftIds = shifts.map(s => s.id).filter((id) => {
        const row = rows.find(r => r.shift_id === id);
        return row ? (!row.is_locked || !row.credit_locked) && isStale(row, cutoff) : lockDay;
    });
    if (!lockDay && shiftIds.length === 0) return { lock: dayLock, changed: false };
    // Noted for the alert: shifts nobody submitted before the day closed
    const unsubmitted = lockDay ? shifts.filter((s) => !rows.find((r) => r.shift_id === s.id)?.is_locked).map((s) => s.name) : [];

    // Required here so that tests can swap it out before the first auto-lock.
    const { propagateOpeningStockFromLastShift } = require('./openingStockService');

    const lock = await auditedTransaction(async (tx) => {
        let result = dayLock;
        if (lockDay) {
            const locked = { is_locked: true, locked_by: null, locked_at: new Date() };
            result = await tx.inventoryLock.upsert({ where: { date: day }, update: locked, create: { date: day, ...locked } });
            await propagateOpeningStockFromLastShift(day, tx);
        }
        for (const shiftId of shiftIds) {
            const closed = { is_locked: true, credit_locked: true, locked_by: null, locked_at: null };
            await tx.shiftLock.upsert({
                where: { date_shift_id: { date: day, shift_id: shiftId } },
                update: closed,
                create: { date: day, shift_id: shiftId, ...closed }
            });
        }
        await createAuditLog({
            userId: SYSTEM_USER_ID,
            action: AUDIT_ACTIONS.AUTO_LOCKED,
            tableName: lockDay ? 'inventory_locks' : 'shift_locks',
            recordId: lockDay ? result.id : undefined,
            newValues: { date, ...(triggeredBy ? { triggered_by: triggeredBy } : { locked_by: 'system' }), shift_ids: shiftIds, ...(unsubmitted.length && { unsubmitted_shifts: unsubmitted }) },
            tx
        });
        return result;
    }, { timeout: DB_TRANSACTION_TIMEOUT_MS });

    return { lock, changed: true };
};

// Screens ask for the day lock and the shift locks of a date at once: share one run per date.
const inFlight = new Map();

/** Closes `date` (YYYY-MM-DD) if it is due. Returns { lock: the day's lock row or null, changed }. */
const autoLockDate = (date, { triggeredBy } = {}) => {
    if (!inFlight.has(date)) {
        inFlight.set(date, applyAutoLock(date, triggeredBy).finally(() => inFlight.delete(date)));
    }
    return inFlight.get(date);
};

module.exports = { autoLockDate, lastCutoff, isStale };
