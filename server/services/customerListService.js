/** The admin customer list: search, balance and activity filters, balances and shop-wide totals. */
const prisma = require('../lib/prisma');
const AppError = require('../utils/AppError');
const { getIndiaDate } = require('../utils/indiaDate');
const { LEDGER_TYPES } = require('../utils/constants');
const { parsePaging, buildPagination } = require('../utils/pagination');
const { toPaise, fromPaise } = require('../utils/customerLedger');
const { toDbDate } = require('./customerLedgerService');

const CUSTOMER_STATUSES = ['pending', 'cleared', 'advance'];
const STATUS_MATCHES = {
    pending: (paise) => paise > 0, // owes money
    cleared: (paise) => paise === 0, // owes nothing and holds nothing (incl. no entries yet)
    advance: (paise) => paise < 0 // paid more than was owed
};

// Today's activity filters: who took credit / who paid today (India date). Value = the ledger entry type.
const CUSTOMER_ACTIVITIES = {
    credit_today: LEDGER_TYPES.CREDIT_GIVEN,
    recovery_today: LEDGER_TYPES.PAYMENT
};

/** Paise of the given entry type per customer dated `date`; entries an old reversal cancelled are left out. */
const activityPaiseByCustomer = async (type, date, customerWhere) => {
    const found = await prisma.customerLedgerEntry.findMany({
        where: { type, entry_date: toDbDate(date), customer: customerWhere },
        select: { id: true, customer_id: true, signed_amount: true }
    });
    const reversals = found.length
        ? await prisma.customerLedgerEntry.findMany({
            where: { reverses_entry_id: { in: found.map(e => e.id) } },
            select: { reverses_entry_id: true }
        })
        : [];
    const cancelled = new Set(reversals.map(r => r.reverses_entry_id));
    const byCustomer = new Map();
    found.filter(e => !cancelled.has(e.id)).forEach((e) => {
        byCustomer.set(e.customer_id, (byCustomer.get(e.customer_id) || 0) + Math.abs(toPaise(e.signed_amount)));
    });
    return byCustomer;
};

/** Narrows the search to a balance status and / or today's activity. */
const narrowByBalanceAndActivity = async (where, status, activity) => {
    // Balances are not stored, so the matching customers' sums decide which ids qualify for a status.
    let rowsWhere = where;
    if (status) {
        const [matching, sums] = await Promise.all([
            prisma.customer.findMany({ where, select: { id: true } }),
            prisma.customerLedgerEntry.groupBy({
                by: ['customer_id'],
                where: { customer: where },
                _sum: { signed_amount: true }
            })
        ]);
        const paiseById = new Map(sums.map(s => [s.customer_id, toPaise(s._sum.signed_amount || 0)]));
        const ids = matching.map(c => c.id).filter(id => STATUS_MATCHES[status](paiseById.get(id) || 0));
        rowsWhere = { ...where, id: { in: ids } };
    }

    // Today's credit / recovery: only customers with such an entry dated today (combines with status and search).
    let todayPaise = new Map();
    if (activity) {
        todayPaise = await activityPaiseByCustomer(CUSTOMER_ACTIVITIES[activity], getIndiaDate(), rowsWhere);
        const statusIds = rowsWhere.id?.in; // already narrowed by status: keep only those
        const ids = [...todayPaise.keys()].filter(id => !statusIds || statusIds.includes(id));
        rowsWhere = { ...rowsWhere, id: { in: ids } };
    }

    return { rowsWhere, todayPaise };
};

/** One page of customers with balances, plus totals across all active customers. */
const loadCustomerList = async (query) => {
    const { search, include_inactive, status, activity } = query;
    const paging = parsePaging(query);
    if (status !== undefined && status !== '' && !CUSTOMER_STATUSES.includes(status)) {
        throw new AppError("status must be 'pending', 'cleared' or 'advance'", 400);
    }
    if (activity !== undefined && activity !== '' && !CUSTOMER_ACTIVITIES[activity]) {
        throw new AppError("activity must be 'credit_today' or 'recovery_today'", 400);
    }

    const term = search ? String(search).trim() : '';
    const where = {
        ...(include_inactive !== 'true' && { is_active: true }),
        ...(term && {
            OR: [
                { name: { contains: term, mode: 'insensitive' } },
                { mobile: { contains: term } }
            ]
        })
    };

    const { rowsWhere, todayPaise } = await narrowByBalanceAndActivity(where, status, activity);

    const total = await prisma.customer.count({ where: rowsWhere });
    const pagination = buildPagination({ ...paging, total });

    const customers = await prisma.customer.findMany({
        where: rowsWhere,
        include: { creator: { select: { username: true } } },
        orderBy: [{ display_order: 'asc' }, { name: 'asc' }],
        skip: (pagination.page - 1) * pagination.limit,
        take: pagination.limit
    });

    // Balances for the rows on this page, and the totals across ALL active customers.
    const [pageSums, activeSums] = await Promise.all([
        prisma.customerLedgerEntry.groupBy({
            by: ['customer_id'],
            where: { customer_id: { in: customers.map(c => c.id) } },
            _sum: { signed_amount: true }
        }),
        prisma.customerLedgerEntry.groupBy({
            by: ['customer_id'],
            where: { customer: { is_active: true } },
            _sum: { signed_amount: true }
        })
    ]);
    const balanceById = new Map(pageSums.map(s => [s.customer_id, toPaise(s._sum.signed_amount || 0)]));

    const rows = customers.map(({ creator, ...c }) => ({
        ...c,
        created_by_name: creator?.username ?? null,
        balance: fromPaise(balanceById.get(c.id) || 0),
        ...(activity && { today_amount: fromPaise(todayPaise.get(c.id) || 0) })
    }));
    // Outstanding is only what customers owe; advances are not netted off against it but reported on their own.
    const activePaise = activeSums.map(s => toPaise(s._sum.signed_amount || 0));
    const totalOutstanding = fromPaise(activePaise.filter(p => p > 0).reduce((a, p) => a + p, 0));
    const totalAdvance = fromPaise(-activePaise.filter(p => p < 0).reduce((a, p) => a + p, 0));
    const pendingCount = activePaise.filter(p => p > 0).length;
    const advanceCount = activePaise.filter(p => p < 0).length;

    return {
        customers: rows,
        total_outstanding: totalOutstanding,
        total_advance: totalAdvance,
        pending_count: pendingCount,
        advance_count: advanceCount,
        pagination
    };
};

module.exports = { loadCustomerList };
