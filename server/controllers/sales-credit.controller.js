/**
 * sales-credit.controller.js — Customer credit for salespersons (collect money / record credit).
 *
 * A deliberately narrow surface next to the admin-only customers controller:
 *   - customers: id, name, mobile and balance only (no creator, no deleted customers)
 *   - ledger: read-only
 *   - entries: create only — dated today unless the salesperson picks an earlier date (never a future one); refused when that date is locked (admin or auto-lock), a payment above what is owed is kept as an advance only when confirmed (allow_excess), refused once their shift or the day is locked, and an identical
 *     entry repeated within a minute is refused. There is no edit or delete; admins correct mistakes.
 * Customers can never be created or changed from here.
 */

const prisma = require('../lib/prisma');
const asyncHandler = require('../middleware/asyncHandler');
const AppError = require('../utils/AppError');
const { schemas, validate, parseId } = require('../utils/validate');
const { DB_TRANSACTION_TIMEOUT_MS } = require('../utils/constants');
const { parsePaging, buildPagination } = require('../utils/pagination');
const { toPaise, fromPaise } = require('../utils/customerLedger');
const { getIndiaDate, toDbDate, formatEntry, recordLedgerEntry, loadLedgerView } = require('../services/customerLedgerService');
const { loadDailySummary } = require('../services/dailySummaryService');
const { loadCreditReport } = require('../services/creditReportService');

const DUPLICATE_WINDOW_MS = 60 * 1000;
const MAX_SEARCH_LENGTH = 100;

/**
 * Salespersons stop recording customer money once the day's books are closed: when their shift's credit lock is
 * on (set when they finalize; admin can release it separately from the stock lock), or the whole day has been locked by an admin. An admin unlocking re-opens it.
 */
const assertEntriesOpen = async (shiftId, date) => {
    const day = toDbDate(date);
    if (shiftId) {
        const shiftLock = await prisma.shiftLock.findUnique({ where: { date_shift_id: { date: day, shift_id: shiftId } } });
        if (shiftLock?.credit_locked) throw new AppError('Your shift has been finalized and customer credit is locked for this date. Contact admin to record more entries.', 403);
    }
    const dayLock = await prisma.inventoryLock.findUnique({ where: { date: day } });
    if (dayLock?.is_locked) throw new AppError('This date has been locked by admin or the auto-lock. Contact admin to record more entries.', 403);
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
    res.status(200).json({ ...view, customer: { id: view.customer.id, name: view.customer.name, mobile: view.customer.mobile } });
});

const createEntry = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'Customer ID');
    const data = validate(schemas.salesCreateLedgerEntry, req, res);
    if (!data) return;

    const today = getIndiaDate();
    const entryDate = data.entry_date || today;
    if (entryDate > today) throw new AppError('Entry date cannot be in the future', 400);
    await assertEntriesOpen(req.user.shift_id, entryDate); // the chosen date's lock, whether set by admin or by the auto-lock

    const entry = await prisma.$transaction(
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

module.exports = { getCustomers, getCustomerLedger, createEntry, getDailySummary, getReport };
