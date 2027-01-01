/**
 * creditReportService.js — the credit-given / payment-recovered report between two dates.
 *
 * Shared by the admin report (optionally filtered to one "added by" person) and the salesperson report
 * (always filtered to the caller). Entries an old reversal cancelled never happened and are left out;
 * opening balances are not credit given. Totals cover the whole range; only the detailed rows are paged.
 */

const prisma = require('../lib/prisma');
const { getIndiaDate } = require('../utils/indiaDate');
const AppError = require('../utils/AppError');
const { parseDateParam } = require('../utils/validate');
const { LEDGER_TYPES } = require('../utils/constants');
const { parsePaging, buildPagination } = require('../utils/pagination');
const { toPaise, fromPaise } = require('../utils/customerLedger');
const { toDbDate, toDateString, ENTRY_INCLUDE, formatEntry } = require('./customerLedgerService');

const STRICT_DATE = /^\d{4}-\d{2}-\d{2}$/;

const reportDate = (raw, fallback, label) => {
    if (raw === undefined) return fallback;
    if (typeof raw !== 'string' || !STRICT_DATE.test(raw)) throw new AppError(`${label} must be a valid date (YYYY-MM-DD)`, 400);
    return toDateString(parseDateParam(raw));
};

/**
 * @param {object} query      req.query: from, to (YYYY-MM-DD, default today), page, limit
 * @param {{createdBy?: number, withPeople?: boolean}} options  only entries recorded by createdBy when set;
 *        withPeople also returns `by_person` (credit / recovered per person for the whole range, ignoring createdBy)
 * @returns {{from, to, rows, pagination, totals, by_person?}}
 */
const loadCreditReport = async (query, { createdBy, withPeople = false } = {}) => {
    const today = getIndiaDate();
    const from = reportDate(query.from, today, 'From date');
    const to = reportDate(query.to, today, 'To date');
    if (from > to) throw new AppError('From date cannot be after To date', 400);
    if (to > today) throw new AppError('Date cannot be in the future', 400);

    const found = await prisma.customerLedgerEntry.findMany({
        where: {
            type: { in: [LEDGER_TYPES.CREDIT_GIVEN, LEDGER_TYPES.PAYMENT] },
            entry_date: { gte: toDbDate(from), lte: toDbDate(to) },
            // With the per-person summary the whole range is read once and narrowed below.
            ...(createdBy && !withPeople && { created_by: createdBy })
        },
        include: {
            ...ENTRY_INCLUDE,
            customer: { select: { id: true, name: true, mobile: true } }
        },
        orderBy: [{ entry_date: 'asc' }, { id: 'asc' }]
    });

    const reversals = found.length
        ? await prisma.customerLedgerEntry.findMany({
            where: { reverses_entry_id: { in: found.map(e => e.id) } },
            select: { reverses_entry_id: true }
        })
        : [];
    const cancelled = new Set(reversals.map(r => r.reverses_entry_id));
    const everyone = found.filter(e => !cancelled.has(e.id));

    const people = new Map();
    if (withPeople) {
        everyone.forEach((e) => {
            const row = people.get(e.created_by) || { user_id: e.created_by, name: e.creator?.username ?? 'Unknown', credit: 0, recovered: 0, entries: 0 };
            const paise = Math.abs(toPaise(e.signed_amount));
            if (e.type === LEDGER_TYPES.PAYMENT) row.recovered += paise; else row.credit += paise;
            row.entries += 1;
            people.set(e.created_by, row);
        });
    }

    const live = createdBy && withPeople ? everyone.filter(e => e.created_by === createdBy) : everyone;

    let credit = 0;
    let recovered = 0;
    live.forEach((e) => {
        const paise = Math.abs(toPaise(e.signed_amount));
        if (e.type === LEDGER_TYPES.PAYMENT) recovered += paise; else credit += paise;
    });

    const pagination = buildPagination({ ...parsePaging(query), total: live.length });
    const pageRows = live.slice((pagination.page - 1) * pagination.limit, pagination.page * pagination.limit);

    return {
        from,
        to,
        rows: pageRows.map(e => ({
            ...formatEntry(e),
            customer_id: e.customer_id,
            customer_name: e.customer.name,
            customer_mobile: e.customer.mobile
        })),
        pagination,
        totals: { credit_given: fromPaise(credit), recovered: fromPaise(recovered), entries: live.length },
        ...(withPeople && {
            by_person: [...people.values()]
                .sort((a, b) => a.name.localeCompare(b.name))
                .map(p => ({ user_id: p.user_id, name: p.name, credit_given: fromPaise(p.credit), recovered: fromPaise(p.recovered), entries: p.entries }))
        })
    };
};

module.exports = { loadCreditReport, reportDate };
