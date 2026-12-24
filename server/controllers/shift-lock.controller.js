const prisma = require('../lib/prisma');
const asyncHandler = require('../middleware/asyncHandler');
const AppError = require('../utils/AppError');
const { parseId } = require('../utils/validate');
const { createAuditLog, AUDIT_ACTIONS } = require('../utils/auditLog');
const { notifySlack, SLACK_EVENTS } = require('../utils/slack');
const { autoLockDate } = require('../services/autoLockService');

/**
 * Parses and validates the :date and :shiftId route params shared by lockShift/unlockShift.
 */
const parseDateAndShiftId = (date, shiftId) => {
    const targetDate = new Date(date);
    if (isNaN(targetDate.getTime())) throw new AppError('Invalid date format. Use YYYY-MM-DD', 400);
    const shiftIdNum = parseId(shiftId, 'Shift ID');
    return { targetDate, shiftIdNum };
};

const LOCK_SCOPES = ['stock', 'credit', 'both'];

/**
 * Reads ?scope=stock|credit|both (default both). `stock` = the salesperson's stock entries,
 * `credit` = their customer credit entries; each can be locked / unlocked on its own.
 */
const parseScope = (query) => {
    const scope = query.scope ?? 'both';
    if (!LOCK_SCOPES.includes(scope)) throw new AppError("Invalid scope. Use 'stock', 'credit' or 'both'", 400);
    return scope;
};

/** Lock columns touched by a scope, all set to `value`. */
const scopeFlags = (scope, value) => ({
    ...(scope !== 'credit' && { is_locked: value }),
    ...(scope !== 'stock' && { credit_locked: value })
});

/**
 * GET /api/inventory/shift-lock/:date
 * Returns lock status for every shift on the given date.
 * Any authenticated user can call this (used by salesperson to see their lock state
 * and by admin to see all shifts).
 */
const getShiftLockStatus = asyncHandler(async (req, res) => {
    const { date } = req.params;
    const targetDate = new Date(date);
    if (isNaN(targetDate.getTime())) throw new AppError('Invalid date format. Use YYYY-MM-DD', 400);

    await autoLockDate(targetDate.toISOString().slice(0, 10));

    const shifts = await prisma.shift.findMany({ orderBy: { display_order: 'asc' } });

    const locks = await prisma.shiftLock.findMany({
        where: { date: targetDate },
        include: { locker: { select: { id: true, username: true } } }
    });
    const lockMap = {};
    locks.forEach(l => { lockMap[l.shift_id] = l; });

    const result = shifts.map(shift => {
        const lock = lockMap[shift.id];
        return {
            shift_id: shift.id,
            shift_name: shift.name,
            login_time: shift.login_time,
            display_order: shift.display_order,
            is_last_shift: shift.is_last_shift,
            is_locked: lock?.is_locked ?? false,
            credit_locked: lock?.credit_locked ?? false,
            locked_at: lock?.locked_at ?? null,
            locked_by: lock?.locker ? { id: lock.locker.id, username: lock.locker.username } : null
        };
    });

    res.status(200).json(result);
});

/**
 * DELETE /api/inventory/shift-lock/:date/:shiftId
 * Admin unlocks a specific shift so the salesperson can re-edit and re-submit.
 */
const unlockShift = asyncHandler(async (req, res) => {
    const { date, shiftId } = req.params;
    const { targetDate, shiftIdNum } = parseDateAndShiftId(date, shiftId);
    const scope = parseScope(req.query);
    // An unknown shift would otherwise reach the FK constraint and get its generic "Cannot delete" message.
    if (!(await prisma.shift.findUnique({ where: { id: shiftIdNum }, select: { id: true } }))) throw new AppError('Shift not found', 404);
    const flags = scopeFlags(scope, false);

    const lock = await prisma.shiftLock.upsert({
        where: { date_shift_id: { date: targetDate, shift_id: shiftIdNum } },
        update: {
            ...flags,
            locked_by: req.user.id,
            ...(scope !== 'credit' && { locked_at: null }),
            updated_at: new Date()
        },
        create: {
            date: targetDate,
            shift_id: shiftIdNum,
            is_locked: false,
            credit_locked: false,
            ...flags,
            locked_by: req.user.id
        }
    });

    await createAuditLog({
        userId: req.user.id,
        action: AUDIT_ACTIONS.SHIFT_UNLOCKED,
        tableName: 'shift_locks',
        recordId: lock.id,
        newValues: { date, shift_id: shiftIdNum, scope },
        ipAddress: req.ip
    });

    void notifySlack(SLACK_EVENTS.SHIFT_UNLOCKED, {
        date,
        shiftId: shiftIdNum,
        scope,
        userId: req.user.id
    });

    res.status(200).json(lock);
});

/**
 * POST /api/inventory/shift-lock/:date/:shiftId
 * Admin manually locks a specific shift (e.g., end of day override).
 */
const lockShift = asyncHandler(async (req, res) => {
    const { date, shiftId } = req.params;
    const { targetDate, shiftIdNum } = parseDateAndShiftId(date, shiftId);
    const scope = parseScope(req.query);
    // An unknown shift would otherwise reach the FK constraint and get its generic "Cannot delete" message.
    if (!(await prisma.shift.findUnique({ where: { id: shiftIdNum }, select: { id: true } }))) throw new AppError('Shift not found', 404);
    const flags = scopeFlags(scope, true);

    const lock = await prisma.shiftLock.upsert({
        where: { date_shift_id: { date: targetDate, shift_id: shiftIdNum } },
        update: {
            ...flags,
            locked_by: req.user.id,
            ...(scope !== 'credit' && { locked_at: new Date() }),
            updated_at: new Date()
        },
        create: {
            date: targetDate,
            shift_id: shiftIdNum,
            is_locked: false,
            credit_locked: false,
            ...flags,
            locked_by: req.user.id,
            ...(scope !== 'credit' && { locked_at: new Date() })
        }
    });

    await createAuditLog({
        userId: req.user.id,
        action: AUDIT_ACTIONS.SHIFT_LOCKED,
        tableName: 'shift_locks',
        recordId: lock.id,
        newValues: { date, shift_id: shiftIdNum, scope },
        ipAddress: req.ip
    });

    res.status(200).json(lock);
});

module.exports = { getShiftLockStatus, unlockShift, lockShift };
