/**
 * sales-credit.controller.js — Customer credit for salespersons (collect money / record credit).
 *
 * A deliberately narrow surface next to the admin-only customers controller:
 *   - customers: id, name, mobile and balance only (no creator, no deleted customers)
 *   - ledger: read-only
 *   - entries: create only — dated today unless the salesperson picks an earlier date (never a future one); refused when that date is locked (admin or auto-lock), a payment above what is owed is kept as an advance only when confirmed (allow_excess), refused once their shift or the day is locked, and an identical
 *     entry repeated within a minute is refused
 *   - edit / delete: only entries the caller recorded, only while the entry's date is open (see assertEntriesOpen)
 *     and only for today, or for an earlier date an admin has unlocked. Moving an entry to another date needs both dates open by that rule.
 * Customers can never be created or changed from here.
 */

const prisma = require('../lib/prisma');
const { getIndiaDate } = require('../utils/indiaDate');
const asyncHandler = require('../middleware/asyncHandler');
const { auditedTransaction } = require('../utils/auditLine');
const AppError = require('../utils/AppError');
const { schemas, validate, parseId } = require('../utils/validate');
const { DB_TRANSACTION_TIMEOUT_MS } = require('../utils/constants');
const { parsePaging, buildPagination } = require('../utils/pagination');
const { toPaise, fromPaise } = require('../utils/customerLedger');
const { toDbDate, formatEntry, recordLedgerEntry, changeLedgerEntry, removeLedgerEntry, loadLedgerView, toDateString } = require('../services/customerLedgerService');
const { recordBulkEntries } = require('../services/bulkEntryService');
const { loadDailySummary } = require('../services/dailySummaryService');
const { loadCreditReport } = require('../services/creditReportService');
const { autoLockDate, lastCutoff, isStale } = require('../services/autoLockService');

const DUPLICATE_WINDOW_MS = 60 * 1000;
const MAX_SEARCH_LENGTH = 100;

/**
 * Why customer money for a date is closed to a salesperson, or null when it is open. Closed once their shift's
 * credit lock is on (set when they finalize; admin can release it separately from the stock lock), or the whole
 * day has been locked. An admin unlocking re-opens it.
 */
const lockedReason = (shiftLock, dayLock) => {
    if (shiftLock?.credit_locked) return 'Your shift has been finalized and customer credit is locked for this date. Contact admin to record more entries.';
    if (dayLock?.is_locked) return 'This date has been locked by admin or the auto-lock. Contact admin to record more entries.';
    return null;
};

/**
 * Why an existing entry of `date` cannot be edited or deleted, or null when it can. On top of the locks above,
 * an earlier date must have been unlocked by an admin (the shift's credit lock released, or the day unlocked by
 * hand): a past day that simply has not been auto-locked yet stays read-only.
 */
const changeClosedReason = (date, shiftLock, dayLock) => {
    const cutoff = lastCutoff();
    // An unlock of a past date lasts until the next 1 AM.
    const expired = date < cutoff.day && [shiftLock, dayLock].some(l => l && isStale(l, cutoff));
    if (expired) return 'This date has been locked by admin or the auto-lock. Contact admin to record more entries.';
    const reason = lockedReason(shiftLock, dayLock);
    if (reason || date === getIndiaDate()) return reason;
    const unlockedByAdmin = Boolean(shiftLock) || (dayLock?.locked_by ?? null) !== null;
    return unlockedByAdmin ? null : 'Only today\'s entries can be changed. Contact admin to unlock this date.';
};

const readLocks = async (client, shiftId, date) => {
    const day = toDbDate(date);
    const shiftLock = shiftId
        ? await client.shiftLock.findUnique({ where: { date_shift_id: { date: day, shift_id: shiftId } } })
        : null;
    const dayLock = await client.inventoryLock.findUnique({ where: { date: day } });
    return { shiftLock, dayLock };
};

const assertEntriesOpen = async (shiftId, date) => {
    const { shiftLock, dayLock } = await readLocks(prisma, shiftId, date);
    const reason = lockedReason(shiftLock, dayLock);
    if (reason) throw new AppError(reason, 403);
};

/**
 * Guard for edit / delete: the caller's own entry, on a date that is open for changes. An edit that moves the
 * entry (`newDate`) needs that date open by the same rule.
 */
const ownOpenEntry = (tx, user, newDate) => async (entry) => {
    if (entry.created_by !== user.id) throw new AppError('You can only change entries you recorded', 403);
    const date = toDateString(entry.entry_date);
    const { shiftLock, dayLock } = await readLocks(tx, user.shift_id, date);
    const reason = changeClosedReason(date, shiftLock, dayLock);
    if (reason) throw new AppError(reason, 403);
    if (!newDate || newDate === date) return;
    const target = await readLocks(tx, user.shift_id, newDate);
    const targetReason = changeClosedReason(newDate, target.shiftLock, target.dayLock);
    if (targetReason) throw new AppError(`Cannot move this entry to ${newDate}. ${targetReason}`, 403);
};

/** Closes the entry's date first when it is due (outside the change transaction). */
const autoLockEntryDate = async (entryId) => {
    const entry = await prisma.customerLedgerEntry.findUnique({ where: { id: entryId }, select: { entry_date: true } });
    if (entry) await autoLockDate(toDateString(entry.entry_date));
};

/** Marks each entry with `can_edit`, reading the locks once per distinct date of the caller's own entries. */
const withCanEdit = async (entries, user) => {
    const isOwn = (e) => e.created_by === user.id && e.type !== 'REVERSAL' && !e.is_reversed;
    const dates = [...new Set(entries.filter(isOwn).map(e => e.entry_date))];
    const open = new Map(await Promise.all(dates.map(async (date) => {
        const { shiftLock, dayLock } = await readLocks(prisma, user.shift_id, date);
        return [date, !changeClosedReason(date, shiftLock, dayLock)];
    })));
    return entries.map(e => ({ ...e, can_edit: isOwn(e) && open.get(e.entry_date) }));
};

const getCustomers = asyncHandler(async (req, res) => {
    const term = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, MAX_SEARCH_LENGTH) : '';
    const where = {
        is_active: true,
        ...(term && { name: { contains: term, mode: 'insensitive' } })
    };

    const total = await prisma.customer.count({ where });
    const pagination = buildPagination({ ...parsePaging(req.query), total });
    const customers = await prisma.customer.findMany({
        where,
        select: { id: true, name: true, mobile: true },
        orderBy: [{ display_order: 'asc' }, { name: 'asc' }], // the order an admin set by drag and drop
        skip: (pagination.page - 1) * pagination.limit,
        take: pagination.limit
    });

    const sums = await prisma.customerLedgerEntry.groupBy({
        by: ['customer_id'],
        where: { customer_id: { in: customers.map(c => c.id) } },
        _sum: { signed_amount: true }
    });
    const paiseById = new Map(sums.map(s => [s.customer_id, toPaise(s._sum.signed_amount || 0)]));

    res.status(200).json({
        customers: customers.map(c => ({ id: c.id, name: c.name, mobile: c.mobile, balance: fromPaise(paiseById.get(c.id) || 0) })),
        pagination
    });
});

const getCustomerLedger = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'Customer ID');
    const view = await loadLedgerView(prisma, id, req.query);
    // A deleted customer is gone as far as a salesperson can tell.
    if (!view.customer.is_active) throw new AppError('Customer not found', 404);
    res.status(200).json({
        ...view,
        entries: await withCanEdit(view.entries, req.user),
        customer: { id: view.customer.id, name: view.customer.name, mobile: view.customer.mobile }
    });
});

const createEntry = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'Customer ID');
    const data = validate(schemas.salesCreateLedgerEntry, req, res);
    if (!data) return;

    const today = getIndiaDate();
    const entryDate = data.entry_date || today;
    if (entryDate > today) throw new AppError('Entry date cannot be in the future', 400);
    await autoLockDate(entryDate);
    await assertEntriesOpen(req.user.shift_id, entryDate); // the chosen date's lock, whether set by admin or by the auto-lock

    const entry = await auditedTransaction(
        (tx) => recordLedgerEntry(tx, {
            customerId: id,
            data,
            entryDate,
            allowExcess: data.allow_excess,
            duplicateWindowMs: DUPLICATE_WINDOW_MS,
            source: 'salesperson',
            user: req.user,
            ip: req.ip
        }),
        { timeout: DB_TRANSACTION_TIMEOUT_MS }
    );

    res.status(201).json(formatEntry(entry));
});

/** Many customers at once, under the same date and lock rules as createEntry. */
const createBulkEntries = asyncHandler(async (req, res) => {
    const data = validate(schemas.bulkLedgerEntries, req, res);
    if (!data) return;

    const today = getIndiaDate();
    const entryDate = data.entry_date || today;
    if (entryDate > today) throw new AppError('Entry date cannot be in the future', 400);
    await autoLockDate(entryDate);
    await assertEntriesOpen(req.user.shift_id, entryDate);

    res.status(201).json({ entries: await recordBulkEntries(data, { entryDate, source: 'salesperson', user: req.user, ip: req.ip }) });
});

const updateEntry = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'Customer ID');
    const entryId = parseId(req.params.entryId, 'Entry ID');
    const data = validate(schemas.salesUpdateLedgerEntry, req, res);
    if (!data) return;
    if (data.entry_date > getIndiaDate()) throw new AppError('Entry date cannot be in the future', 400);
    await autoLockEntryDate(entryId);
    if (data.entry_date) await autoLockDate(data.entry_date);

    const updated = await auditedTransaction(
        (tx) => changeLedgerEntry(tx, {
            customerId: id, entryId, data, user: req.user, ip: req.ip,
            source: 'salesperson', authorize: ownOpenEntry(tx, req.user, data.entry_date)
        }),
        { timeout: DB_TRANSACTION_TIMEOUT_MS }
    );

    res.status(200).json(formatEntry(updated));
});

const deleteEntry = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'Customer ID');
    const entryId = parseId(req.params.entryId, 'Entry ID');

    await autoLockEntryDate(entryId);
    await auditedTransaction(
        (tx) => removeLedgerEntry(tx, {
            customerId: id, entryId, user: req.user, ip: req.ip,
            source: 'salesperson', authorize: ownOpenEntry(tx, req.user)
        }),
        { timeout: DB_TRANSACTION_TIMEOUT_MS }
    );

    res.status(200).json({ message: 'Entry deleted' });
});

/**
 * Read-only daily summary in the admin Daily Summary's shape, but only active customers and only the
 * credit / payment entries the calling salesperson recorded.
 */
const getDailySummary = asyncHandler(async (req, res) => {
    res.status(200).json(await loadDailySummary(req.query, { activeOnly: true, createdBy: req.user.id }));
});

/**
 * The caller's own credit given and payments recovered between two dates (default today), with totals for the
 * whole range — so a salesperson can track a month. Only entries they recorded; never anyone else's.
 */
const getReport = asyncHandler(async (req, res) => {
    res.status(200).json(await loadCreditReport(req.query, { createdBy: req.user.id }));
});

module.exports = { getCustomers, getCustomerLedger, createEntry, createBulkEntries, updateEntry, deleteEntry, getDailySummary, getReport };
