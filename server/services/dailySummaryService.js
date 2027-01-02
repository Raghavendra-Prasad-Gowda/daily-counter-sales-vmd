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

/** `?date=` (strict YYYY-MM-DD, default today in India, never in the future) → `{ date, day }`. */
const parseSummaryDate = (query) => {
    const today = getIndiaDate();
    const raw = query.date;
    if (raw !== undefined && (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw))) {
        throw new AppError('Invalid date format. Use YYYY-MM-DD', 400);
    }
    const date = raw ? toDateString(parseDateParam(raw)) : today;
    if (date > today) throw new AppError('Date cannot be in the future', 400);
    return { date, day: toDbDate(date) };
};

// Customers in the order the admin set on the customer credit page (display_order), then by name —
// the same order GET /api/customers uses. A customer with no position yet goes last.
const byAdminOrder = (a, b) =>
    (a.display_order ?? Number.MAX_SAFE_INTEGER) - (b.display_order ?? Number.MAX_SAFE_INTEGER)
    || a.name.localeCompare(b.name);

/**
 * `activeOnly` leaves deleted customers out (salespersons never see them).
 * `createdBy` (a user id) limits the day's credit / recovery figures to entries that user recorded.
 * Each customer's balance stays their real balance, but `total_outstanding` becomes that user's own: see below.
 * Returns the response body.
 */
const loadDailySummary = async (query, { activeOnly = false, createdBy = null } = {}) => {
    const view = query.view;
    if (view !== undefined && view !== '' && !SUMMARY_VIEWS.includes(view)) {
        throw new AppError("view must be 'credit' or 'recovery'", 400);
    }
    const { date, day } = parseSummaryDate(query);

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
    const [customers, balances, activeBalances, ownBalances] = await Promise.all([
        ids.length ? prisma.customer.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, mobile: true, display_order: true } }) : [],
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
        }),
        createdBy == null ? null : prisma.customerLedgerEntry.groupBy({
            by: ['customer_id'],
            where: {
                customer: { is_active: true }, entry_date: { lte: day }, created_by: createdBy,
                type: { in: [LEDGER_TYPES.CREDIT_GIVEN, LEDGER_TYPES.PAYMENT] }
            },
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
            balance_owed: fromPaise(balanceById.get(c.id) || 0),
            display_order: c.display_order
        }))
        .sort(byAdminOrder)
        .map(({ display_order: _order, ...row }) => row);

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
    // Everything owed by all active customers at the end of that day, whether or not they had activity.
    // Advances (negative balances) are not netted off; they are reported separately.
    const activePaise = activeBalances.map(b => toPaise(b._sum.signed_amount || 0));
    let outstanding = owedOf(activePaise);
    let advance = advanceOf(activePaise);
    // For one user: per customer, the credit they gave less what they collected, never more than the
    // customer really owes (someone else may have collected it). An advance belongs to no one user.
    if (ownBalances) {
        const realById = new Map(activeBalances.map((b, i) => [b.customer_id, activePaise[i]]));
        outstanding = owedOf(ownBalances.map(b => Math.min(toPaise(b._sum.signed_amount || 0), realById.get(b.customer_id) || 0)));
        advance = 0;
    }
    return {
        date,
        view: view || null,
        rows: rows.slice((pagination.page - 1) * pagination.limit, pagination.page * pagination.limit),
        pagination,
        totals: { credit_given: sum('credit_given'), recovered: sum('recovered'), balance_owed: owedOf(rows.map(r => toPaise(r.balance_owed))), advance_held: advanceOf(rows.map(r => toPaise(r.balance_owed))) },
        total_outstanding: outstanding,
        total_advance: advance
    };
};


const ADMIN_COLUMN = 'admin';
const emptyCell = () => ({ credit: 0, recovered: 0, creditEntries: [], paymentEntries: [] });
const cellOut = (c) => ({
    credit_given: fromPaise(c.credit),
    recovered: fromPaise(c.recovered),
    products: mergeProducts(c.creditEntries),
    payment_modes: distinct(c.paymentEntries.map(e => e.payment_mode))
});

/**
 * One day's customer credit split by the person who recorded it, for the admin "Aggregated Credit" screen:
 * one column per salesperson (every active salesperson, plus any inactive one with entries that day),
 * ordered by shift, then one "Admin" column for entries any admin recorded. Each customer row has a cell
 * per column and the day's totals; `balance_owed` is the customer's real balance at the end of the day.
 * Entries an old reversal cancelled are left out, exactly as in loadDailySummary, so the totals match it.
 */
const loadDailySummaryBySalesperson = async (query) => {
    const { date, day } = parseSummaryDate(query);

    const [dayEntries, salespersons, activeBalances] = await Promise.all([
        prisma.customerLedgerEntry.findMany({
            where: { entry_date: day, type: { in: [LEDGER_TYPES.CREDIT_GIVEN, LEDGER_TYPES.PAYMENT] } },
            include: {
                products: ENTRY_INCLUDE.products,
                customer: { select: { id: true, name: true, mobile: true, display_order: true } },
                creator: { select: { id: true, username: true, role: true, is_active: true, shift: { select: { name: true, display_order: true } } } }
            }
        }),
        prisma.user.findMany({
            where: { role: 'salesperson', is_active: true },
            select: { id: true, username: true, role: true, is_active: true, shift: { select: { name: true, display_order: true } } }
        }),
        prisma.customerLedgerEntry.groupBy({
            by: ['customer_id'],
            where: { customer: { is_active: true }, entry_date: { lte: day } },
            _sum: { signed_amount: true }
        })
    ]);

    const reversals = dayEntries.length
        ? await prisma.customerLedgerEntry.findMany({
            where: { reverses_entry_id: { in: dayEntries.map(e => e.id) } },
            select: { reverses_entry_id: true }
        })
        : [];
    const cancelled = new Set(reversals.map(r => r.reverses_entry_id));
    const live = dayEntries.filter(e => !cancelled.has(e.id));

    // Columns: salespersons by shift order (no shift last), then by name; then Admin.
    const people = new Map(salespersons.map(u => [u.id, u]));
    live.forEach((e) => { if (e.creator && e.creator.role === 'salesperson' && !people.has(e.creator.id)) people.set(e.creator.id, e.creator); });
    const order = (u) => u.shift?.display_order ?? Number.MAX_SAFE_INTEGER;
    const columns = [...people.values()]
        .sort((a, b) => order(a) - order(b) || a.username.localeCompare(b.username))
        .map(u => ({ key: String(u.id), user_id: u.id, name: u.username, shift_name: u.shift?.name ?? null, is_active: u.is_active }));
    columns.push({ key: ADMIN_COLUMN, user_id: null, name: 'Admin', shift_name: null, is_active: true });
    const columnOf = (e) => (e.creator && e.creator.role === 'salesperson' ? String(e.creator.id) : ADMIN_COLUMN);

    const byCustomer = new Map();
    const columnTotals = new Map(columns.map(c => [c.key, emptyCell()]));
    live.forEach((e) => {
        const row = byCustomer.get(e.customer_id) || { customer: e.customer, cells: new Map(), total: emptyCell() };
        const key = columnOf(e);
        const cell = row.cells.get(key) || emptyCell();
        const paise = Math.abs(toPaise(e.signed_amount));
        [cell, row.total, columnTotals.get(key)].forEach((c) => {
            if (e.type === LEDGER_TYPES.PAYMENT) { c.recovered += paise; c.paymentEntries.push(e); } else { c.credit += paise; c.creditEntries.push(e); }
        });
        row.cells.set(key, cell);
        byCustomer.set(e.customer_id, row);
    });

    const ids = [...byCustomer.keys()];
    const balances = ids.length
        ? await prisma.customerLedgerEntry.groupBy({
            by: ['customer_id'],
            where: { customer_id: { in: ids }, entry_date: { lte: day } },
            _sum: { signed_amount: true }
        })
        : [];
    const balanceById = new Map(balances.map(b => [b.customer_id, toPaise(b._sum.signed_amount || 0)]));

    const rows = [...byCustomer.values()]
        .map(({ customer, cells, total }) => ({
            customer_id: customer.id,
            name: customer.name,
            mobile: customer.mobile,
            cells: Object.fromEntries([...cells.entries()].map(([k, c]) => [k, cellOut(c)])),
            credit_given: fromPaise(total.credit),
            recovered: fromPaise(total.recovered),
            balance_owed: fromPaise(balanceById.get(customer.id) || 0),
            display_order: customer.display_order
        }))
        .sort(byAdminOrder)
        .map(({ display_order: _order, ...row }) => row);

    const totalOf = (key) => fromPaise([...columnTotals.values()].reduce((a, c) => a + c[key], 0));
    const activeSums = activeBalances.map(b => toPaise(b._sum.signed_amount || 0));
    return {
        date,
        columns: columns.map(c => {
            const t = columnTotals.get(c.key);
            return { ...c, credit_given: fromPaise(t.credit), recovered: fromPaise(t.recovered), customers: rows.filter(r => r.cells[c.key]).length };
        }),
        rows,
        totals: {
            credit_given: totalOf('credit'),
            recovered: totalOf('recovered'),
            customers: rows.length,
            balance_owed: owedOf(rows.map(r => toPaise(r.balance_owed))),
            advance_held: advanceOf(rows.map(r => toPaise(r.balance_owed)))
        },
        total_outstanding: owedOf(activeSums),
        total_advance: advanceOf(activeSums)
    };
};

module.exports = { loadDailySummary, loadDailySummaryBySalesperson, distinct };
