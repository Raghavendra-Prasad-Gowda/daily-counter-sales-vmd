/**
 * dailySummaryService.js — the per-day customer credit summary, shared by the admin and salesperson controllers.
 */

const prisma = require('../lib/prisma');
const AppError = require('../utils/AppError');
const { parseDateParam } = require('../utils/validate');
const { LEDGER_TYPES } = require('../utils/constants');
const { parsePaging, buildPagination } = require('../utils/pagination');
const { toPaise, fromPaise } = require('../utils/customerLedger');
const { getIndiaDate, toDbDate, toDateString, ENTRY_INCLUDE } = require('./customerLedgerService');

/**
 * Daily activity per customer: how much credit was given and how much was recovered on one day, and
 * what each customer owes as of the end of that day. Only customers with activity that day are listed.
 * Entries an old reversal cancelled are left out of the day's figures (they never really happened);
 * the balance still includes every entry, exactly as the ledger does.
 */
const owedOf = (paises) => fromPaise(paises.filter(p => p > 0).reduce((a, p) => a + p, 0));
const advanceOf = (paises) => fromPaise(-paises.filter(p => p < 0).reduce((a, p) => a + p, 0));

const SUMMARY_VIEWS = ['credit', 'recovery'];

/** Products on a customer's credit entries that day, merged by product (quantities add up; null when none was recorded). */
const mergeProducts = (entries) => {
    const merged = new Map();
    entries.flatMap(e => e.products || []).forEach((p) => {
        const row = merged.get(p.product_id) || { id: p.product_id, name: p.product?.name ?? null, unit: p.product?.unit ?? null, quantity: null };
        if (p.quantity != null) row.quantity = (row.quantity ?? 0) + Number(p.quantity);
        merged.set(p.product_id, row);
    });
    return [...merged.values()];
};
const distinct = (values) => [...new Set(values.filter(Boolean))];

/**
 * `activeOnly` leaves deleted customers out (salespersons never see them).
 * `createdBy` (a user id) limits the day's credit / recovery figures to entries that user recorded.
 * Balances stay the customer's real balance. Returns the response body.
 */
const loadDailySummary = async (query, { activeOnly = false, createdBy = null } = {}) => {
    const today = getIndiaDate();
    const raw = query.date;
    if (raw !== undefined && (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw))) {
        throw new AppError('Invalid date format. Use YYYY-MM-DD', 400);
    }
    const view = query.view;
    if (view !== undefined && view !== '' && !SUMMARY_VIEWS.includes(view)) {
        throw new AppError("view must be 'credit' or 'recovery'", 400);
    }
    const date = raw ? toDateString(parseDateParam(raw)) : today;
    if (date > today) throw new AppError('Date cannot be in the future', 400);
    const day = toDbDate(date);

    const dayEntries = await prisma.customerLedgerEntry.findMany({
        where: {
            entry_date: day,
            type: { in: [LEDGER_TYPES.CREDIT_GIVEN, LEDGER_TYPES.PAYMENT] },
            ...(activeOnly && { customer: { is_active: true } }),
            ...(createdBy != null && { created_by: createdBy })
        },
        include: ENTRY_INCLUDE
    });

    const reversals = dayEntries.length
        ? await prisma.customerLedgerEntry.findMany({
            where: { reverses_entry_id: { in: dayEntries.map(e => e.id) } },
            select: { reverses_entry_id: true }
        })
        : [];
    const cancelled = new Set(reversals.map(r => r.reverses_entry_id));

    const byCustomer = new Map();
    dayEntries.filter(e => !cancelled.has(e.id)).forEach((e) => {
        const row = byCustomer.get(e.customer_id) || { credit: 0, recovered: 0, creditEntries: [], paymentEntries: [] };
        const paise = Math.abs(toPaise(e.signed_amount));
        if (e.type === LEDGER_TYPES.PAYMENT) { row.recovered += paise; row.paymentEntries.push(e); } else { row.credit += paise; row.creditEntries.push(e); }
        byCustomer.set(e.customer_id, row);
    });

    const ids = [...byCustomer.keys()];
    const [customers, balances, activeBalances] = await Promise.all([
        ids.length ? prisma.customer.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, mobile: true } }) : [],
        ids.length
            ? prisma.customerLedgerEntry.groupBy({
                by: ['customer_id'],
                where: { customer_id: { in: ids }, entry_date: { lte: day } },
                _sum: { signed_amount: true }
            })
            : [],
        prisma.customerLedgerEntry.groupBy({
            by: ['customer_id'],
            where: { customer: { is_active: true }, entry_date: { lte: day } },
            _sum: { signed_amount: true }
        })
    ]);
    const balanceById = new Map(balances.map(b => [b.customer_id, toPaise(b._sum.signed_amount || 0)]));

    const allRows = customers
        .map(c => ({
            customer_id: c.id,
            name: c.name,
            mobile: c.mobile,
            credit_given: fromPaise(byCustomer.get(c.id).credit),
            recovered: fromPaise(byCustomer.get(c.id).recovered),
            balance_owed: fromPaise(balanceById.get(c.id) || 0)
        }))
        .sort((a, b) => a.name.localeCompare(b.name));

    // The credit / recovery views list only customers with that kind of entry and add what the person needs
    // to check it: the products and who gave the credit, or the payment mode and who took the payment.
    const detail = {
        credit: (id) => {
            const entries = byCustomer.get(id).creditEntries;
            return { products: mergeProducts(entries), added_by: distinct(entries.map(e => e.creator?.username)) };
        },
        recovery: (id) => {
            const entries = byCustomer.get(id).paymentEntries;
            return { payment_modes: distinct(entries.map(e => e.payment_mode)), added_by: distinct(entries.map(e => e.creator?.username)) };
        }
    };
    const rows = view
        ? allRows.filter(r => (view === 'credit' ? r.credit_given : r.recovered) > 0).map(r => ({ ...r, ...detail[view](r.customer_id) }))
        : allRows;

    // credit_given / recovered always cover the whole day (the summary cards show both whichever view is open);
    // balance_owed / advance_held cover the customers listed, so they follow the view.
    const sum = (key) => fromPaise(allRows.reduce((acc, r) => acc + toPaise(r[key]), 0));
    const pagination = buildPagination({ ...parsePaging(query), total: rows.length });
    return {
        date,
        view: view || null,
        rows: rows.slice((pagination.page - 1) * pagination.limit, pagination.page * pagination.limit),
        pagination,
        totals: { credit_given: sum('credit_given'), recovered: sum('recovered'), balance_owed: owedOf(rows.map(r => toPaise(r.balance_owed))), advance_held: advanceOf(rows.map(r => toPaise(r.balance_owed))) },
        // Everything owed by all active customers at the end of that day, whether or not they had activity.
        // Advances (negative balances) are not netted off; they are reported separately.
        total_outstanding: owedOf(activeBalances.map(b => toPaise(b._sum.signed_amount || 0))),
        total_advance: advanceOf(activeBalances.map(b => toPaise(b._sum.signed_amount || 0)))
    };
};


module.exports = { loadDailySummary, owedOf, advanceOf, mergeProducts, distinct, SUMMARY_VIEWS };
