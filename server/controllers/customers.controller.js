/**
 * customers.controller.js — Customer credit ledger (admin only).
 *
 * Customers owe the shop money for goods taken on credit. The balance is never
 * stored: it is always SUM(signed_amount) over the customer's ledger entries,
 * so it carries forward automatically. Every entry — credit, payment or opening
 * balance — is corrected by editing or hard-deleting it; each edit and delete is
 * written to the audit log with the old values. A payment may exceed what is owed only
 * when the caller confirms it (allow_excess): the extra is kept as an advance, i.e. a
 * negative balance. Edits and deletes may never push the ledger further below zero than
 * it already was. (Old REVERSAL rows from before this are kept as
 * read-only history; new reversals can no longer be created.)
 *
 * Every write that touches a customer's ledger first locks the customer row
 * (SELECT ... FOR UPDATE) so concurrent payments cannot overpay.
 */

const prisma = require('../lib/prisma');
const asyncHandler = require('../middleware/asyncHandler');
const AppError = require('../utils/AppError');
const { schemas, validate, parseId, parseDateParam } = require('../utils/validate');
const { DB_TRANSACTION_TIMEOUT_MS, LEDGER_TYPES } = require('../utils/constants');
const { createAuditLog, AUDIT_ACTIONS } = require('../utils/auditLog');
const { parsePaging, buildPagination } = require('../utils/pagination');
const { parseLedgerFilters, applyLedgerFilters, buildFilterOptions } = require('../utils/ledgerFilters');
const { toPaise, fromPaise, withRunningBalance, sumBalance, ledgerFloor } = require('../utils/customerLedger');

const getIndiaDate = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const toDbDate = (yyyyMmDd) => new Date(`${yyyyMmDd}T00:00:00.000Z`);
const toDateString = (d) => new Date(d).toISOString().slice(0, 10);

// Relations loaded with every ledger entry so formatEntry can name the products and the creator.
const ENTRY_INCLUDE = {
    products: { include: { product: { select: { name: true, unit: true } } } },
    creator: { select: { username: true } }
};

/** Returns the ids if every one is an active product; otherwise throws 400. */
const assertActiveProducts = async (tx, ids = []) => {
    if (ids.length === 0) return;
    const found = await tx.product.findMany({ where: { id: { in: ids }, is_active: true }, select: { id: true } });
    if (found.length !== ids.length) throw new AppError('One or more selected products are not available', 400);
};

/** Products chosen on a request as [{ product_id, quantity }]; plain `product_ids` (older clients) mean no quantity. */
const productItemsFrom = (data) => data.products
    ?? (data.product_ids ? data.product_ids.map(product_id => ({ product_id, quantity: null })) : undefined);

const linkRows = (items) => items.map(({ product_id, quantity }) => ({ product_id, quantity: quantity ?? null }));
const productLinks = (items = []) => (items.length ? { products: { create: linkRows(items) } } : {});

const formatEntry = (e, reversedIds = new Set()) => ({
    id: e.id,
    type: e.type,
    amount: Math.abs(Number(e.signed_amount)),
    signed_amount: Number(e.signed_amount),
    payment_mode: e.payment_mode,
    note: e.note,
    products: (e.products || []).map(p => ({
        id: p.product_id,
        name: p.product?.name ?? null,
        unit: p.product?.unit ?? null,
        quantity: p.quantity == null ? null : Number(p.quantity)
    })),
    entry_date: toDateString(e.entry_date),
    reverses_entry_id: e.reverses_entry_id,
    is_reversed: reversedIds.has(e.id),
    created_by: e.created_by,
    created_by_name: e.creator?.username ?? null,
    created_at: e.created_at,
    ...(e.running_balance !== undefined && { running_balance: e.running_balance })
});

/** Locks the customer row for the duration of the transaction and returns it. */
const lockCustomer = async (tx, id) => {
    await tx.$queryRaw`SELECT id FROM customers WHERE id = ${id} FOR UPDATE`;
    const customer = await tx.customer.findUnique({ where: { id } });
    if (!customer) throw new AppError('Customer not found', 404);
    return customer;
};

const assertNameAvailable = async (tx, name, excludeId = null) => {
    const clash = await tx.customer.findFirst({
        where: {
            is_active: true,
            name: { equals: name, mode: 'insensitive' },
            ...(excludeId && { NOT: { id: excludeId } })
        },
        select: { id: true }
    });
    if (clash) throw new AppError('An active customer with this name already exists', 400);
};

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

const getCustomers = asyncHandler(async (req, res) => {
    const { search, include_inactive, status, activity } = req.query;
    const paging = parsePaging(req.query);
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

    res.status(200).json({
        customers: rows,
        total_outstanding: totalOutstanding,
        total_advance: totalAdvance,
        pending_count: pendingCount,
        advance_count: advanceCount,
        pagination
    });
});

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

const getDailySummary = asyncHandler(async (req, res) => {
    const today = getIndiaDate();
    const raw = req.query.date;
    if (raw !== undefined && (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw))) {
        throw new AppError('Invalid date format. Use YYYY-MM-DD', 400);
    }
    const view = req.query.view;
    if (view !== undefined && view !== '' && !SUMMARY_VIEWS.includes(view)) {
        throw new AppError("view must be 'credit' or 'recovery'", 400);
    }
    const date = raw ? toDateString(parseDateParam(raw)) : today;
    if (date > today) throw new AppError('Date cannot be in the future', 400);
    const day = toDbDate(date);

    const dayEntries = await prisma.customerLedgerEntry.findMany({
        where: { entry_date: day, type: { in: [LEDGER_TYPES.CREDIT_GIVEN, LEDGER_TYPES.PAYMENT] } },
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
    const pagination = buildPagination({ ...parsePaging(req.query), total: rows.length });
    res.status(200).json({
        date,
        view: view || null,
        rows: rows.slice((pagination.page - 1) * pagination.limit, pagination.page * pagination.limit),
        pagination,
        totals: { credit_given: sum('credit_given'), recovered: sum('recovered'), balance_owed: owedOf(rows.map(r => toPaise(r.balance_owed))), advance_held: advanceOf(rows.map(r => toPaise(r.balance_owed))) },
        // Everything owed by all active customers at the end of that day, whether or not they had activity.
        // Advances (negative balances) are not netted off; they are reported separately.
        total_outstanding: owedOf(activeBalances.map(b => toPaise(b._sum.signed_amount || 0))),
        total_advance: advanceOf(activeBalances.map(b => toPaise(b._sum.signed_amount || 0)))
    });
});

const STRICT_DATE = /^\d{4}-\d{2}-\d{2}$/;
const reportDate = (raw, fallback, label) => {
    if (raw === undefined) return fallback;
    if (typeof raw !== 'string' || !STRICT_DATE.test(raw)) throw new AppError(`${label} must be a valid date (YYYY-MM-DD)`, 400);
    return toDateString(parseDateParam(raw));
};

/**
 * Customer credit report: every credit given and payment recovered between two dates, optionally for one
 * "added by" person — who gave credit to whom (with products, quantities and note) and how much they recovered.
 * Totals cover the whole range; only the detailed rows are paged.
 * Entries an old reversal cancelled never happened and are left out; opening balances are not credit given.
 */
const getCustomerReport = asyncHandler(async (req, res) => {
    const today = getIndiaDate();
    const from = reportDate(req.query.from, today, 'From date');
    const to = reportDate(req.query.to, today, 'To date');
    if (from > to) throw new AppError('From date cannot be after To date', 400);
    if (to > today) throw new AppError('Date cannot be in the future', 400);

    let createdBy;
    if (req.query.created_by !== undefined && req.query.created_by !== '') {
        createdBy = Number(req.query.created_by);
        if (!Number.isInteger(createdBy) || createdBy <= 0) throw new AppError('Added by filter is invalid', 400);
    }

    const inRange = {
        type: { in: [LEDGER_TYPES.CREDIT_GIVEN, LEDGER_TYPES.PAYMENT] },
        entry_date: { gte: toDbDate(from), lte: toDbDate(to) },
        ...(createdBy && { created_by: createdBy })
    };

    const [found, creators] = await Promise.all([
        prisma.customerLedgerEntry.findMany({
            where: inRange,
            include: {
                ...ENTRY_INCLUDE,
                customer: { select: { id: true, name: true, mobile: true } }
            },
            orderBy: [{ entry_date: 'asc' }, { id: 'asc' }]
        }),
        // Everyone who has ever recorded a credit or payment — the "added by" dropdown.
        prisma.customerLedgerEntry.groupBy({
            by: ['created_by'],
            where: { type: { in: [LEDGER_TYPES.CREDIT_GIVEN, LEDGER_TYPES.PAYMENT] } }
        })
    ]);

    const reversals = found.length
        ? await prisma.customerLedgerEntry.findMany({
            where: { reverses_entry_id: { in: found.map(e => e.id) } },
            select: { reverses_entry_id: true }
        })
        : [];
    const cancelled = new Set(reversals.map(r => r.reverses_entry_id));
    const live = found.filter(e => !cancelled.has(e.id));

    let credit = 0;
    let recovered = 0;
    live.forEach((e) => {
        const paise = Math.abs(toPaise(e.signed_amount));
        if (e.type === LEDGER_TYPES.PAYMENT) recovered += paise; else credit += paise;
    });

    const pagination = buildPagination({ ...parsePaging(req.query), total: live.length });
    const pageRows = live.slice((pagination.page - 1) * pagination.limit, pagination.page * pagination.limit);

    const users = creators.length
        ? await prisma.user.findMany({ where: { id: { in: creators.map(c => c.created_by) } }, select: { id: true, username: true }, orderBy: { username: 'asc' } })
        : [];

    res.status(200).json({
        from,
        to,
        created_by: createdBy ?? null,
        rows: pageRows.map(e => ({
            ...formatEntry(e),
            customer_id: e.customer_id,
            customer_name: e.customer.name,
            customer_mobile: e.customer.mobile
        })),
        pagination,
        totals: { credit_given: fromPaise(credit), recovered: fromPaise(recovered), entries: live.length },
        filter_options: { users: users.map(u => ({ id: u.id, name: u.username })) }
    });
});

const createCustomer = asyncHandler(async (req, res) => {
    const data = validate(schemas.createCustomer, req, res);
    if (!data) return;

    const { name, mobile } = data;

    const customer = await prisma.$transaction(async (tx) => {
        await assertNameAvailable(tx, name);

        // New customers join the end of the list.
        const last = await tx.customer.aggregate({ _max: { display_order: true } });
        const created = await tx.customer.create({
            data: { name, mobile, created_by: req.user.id, display_order: (last._max?.display_order ?? 0) + 1 },
            include: { creator: { select: { username: true } } }
        });

        await createAuditLog({
            userId: req.user.id,
            action: AUDIT_ACTIONS.CUSTOMER_CREATED,
            tableName: 'customers',
            recordId: created.id,
            newValues: { name: created.name, mobile: created.mobile },
            ipAddress: req.ip,
            tx
        });

        return created;
    }, { timeout: DB_TRANSACTION_TIMEOUT_MS });

    const { creator, ...created } = customer;
    res.status(201).json({ ...created, created_by_name: creator?.username ?? null, balance: 0 });
});

/**
 * Saves a new top-to-bottom order for the given customers. They swap among the positions they
 * already hold, so customers on other pages (or hidden by a filter) keep their place.
 */
const reorderCustomers = asyncHandler(async (req, res) => {
    const data = validate(schemas.reorderCustomers, req, res);
    if (!data) return;
    const { customerIds } = data;

    await prisma.$transaction(async (tx) => {
        const existing = await tx.customer.findMany({
            where: { id: { in: customerIds } },
            select: { id: true, display_order: true }
        });
        if (existing.length !== customerIds.length) throw new AppError('One or more customers were not found', 404);

        const slots = existing.map(c => c.display_order).sort((a, b) => a - b);
        for (let i = 0; i < customerIds.length; i++) {
            await tx.customer.update({ where: { id: customerIds[i] }, data: { display_order: slots[i] } });
        }

        await createAuditLog({
            userId: req.user.id,
            action: AUDIT_ACTIONS.CUSTOMER_REORDERED,
            tableName: 'customers',
            newValues: { affected_count: customerIds.length },
            ipAddress: req.ip,
            tx
        });
    }, { timeout: DB_TRANSACTION_TIMEOUT_MS });

    res.status(200).json({ message: 'Customer order updated successfully' });
});

const updateCustomer = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'Customer ID');
    const data = validate(schemas.updateCustomer, req, res);
    if (!data) return;

    const updated = await prisma.$transaction(async (tx) => {
        const existing = await lockCustomer(tx, id);

        const result = await tx.customer.update({
            where: { id },
            data: { mobile: data.mobile }
        });

        await createAuditLog({
            userId: req.user.id,
            action: AUDIT_ACTIONS.CUSTOMER_UPDATED,
            tableName: 'customers',
            recordId: id,
            oldValues: { mobile: existing.mobile },
            newValues: { mobile: result.mobile },
            ipAddress: req.ip,
            tx
        });

        return result;
    }, { timeout: DB_TRANSACTION_TIMEOUT_MS });

    res.status(200).json(updated);
});

const deleteCustomer = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'Customer ID');

    const result = await prisma.$transaction(async (tx) => {
        const customer = await lockCustomer(tx, id);
        if (!customer.is_active) throw new AppError('Customer is already deleted', 400);

        const entries = await tx.customerLedgerEntry.findMany({
            where: { customer_id: id },
            select: { signed_amount: true }
        });
        const balance = sumBalance(entries);
        if (balance > 0) {
            throw new AppError(`Cannot delete: customer still owes ₹${balance.toFixed(2)}. Settle the balance first.`, 400);
        }
        if (balance < 0) {
            throw new AppError(`Cannot delete: customer holds an advance of ₹${Math.abs(balance).toFixed(2)}. Adjust or refund it first.`, 400);
        }

        const deleted = await tx.customer.update({ where: { id }, data: { is_active: false } });

        await createAuditLog({
            userId: req.user.id,
            action: AUDIT_ACTIONS.CUSTOMER_DELETED,
            tableName: 'customers',
            recordId: id,
            oldValues: { name: customer.name, is_active: true },
            newValues: { is_active: false },
            ipAddress: req.ip,
            tx
        });

        return deleted;
    }, { timeout: DB_TRANSACTION_TIMEOUT_MS });

    res.status(200).json(result);
});

const restoreCustomer = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'Customer ID');

    const result = await prisma.$transaction(async (tx) => {
        const customer = await lockCustomer(tx, id);
        if (customer.is_active) throw new AppError('Customer is already active', 400);

        await assertNameAvailable(tx, customer.name, id);

        const restored = await tx.customer.update({ where: { id }, data: { is_active: true } });

        await createAuditLog({
            userId: req.user.id,
            action: AUDIT_ACTIONS.CUSTOMER_RESTORED,
            tableName: 'customers',
            recordId: id,
            oldValues: { is_active: false },
            newValues: { name: customer.name, is_active: true },
            ipAddress: req.ip,
            tx
        });

        return restored;
    }, { timeout: DB_TRANSACTION_TIMEOUT_MS });

    res.status(200).json(result);
});

const getCustomerLedger = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'Customer ID');
    const paging = parsePaging(req.query);
    const filters = parseLedgerFilters(req.query);

    const customer = await prisma.customer.findUnique({ where: { id } });
    if (!customer) throw new AppError('Customer not found', 404);

    // Running balances depend on the whole history, so they are computed over every entry
    // first; filters and paging only narrow which rows are returned.
    const all = await prisma.customerLedgerEntry.findMany({
        where: { customer_id: id },
        include: ENTRY_INCLUDE
    });

    const reversedIds = new Set(all.filter(e => e.reverses_entry_id).map(e => e.reverses_entry_id));
    const matching = applyLedgerFilters(withRunningBalance(all).reverse(), filters); // newest first
    const pagination = buildPagination({ ...paging, total: matching.length });
    const pageRows = matching.slice((pagination.page - 1) * pagination.limit, pagination.page * pagination.limit);

    res.status(200).json({
        customer,
        balance: sumBalance(all),
        entries: pageRows.map(e => formatEntry(e, reversedIds)),
        pagination,
        entries_total: all.length,
        filter_options: buildFilterOptions(all)
    });
});

const createLedgerEntry = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'Customer ID');
    const data = validate(schemas.createLedgerEntry, req, res);
    if (!data) return;

    const entryDate = data.entry_date || getIndiaDate();
    if (entryDate > getIndiaDate()) throw new AppError('Entry date cannot be in the future', 400);

    const signed = data.type === LEDGER_TYPES.PAYMENT ? -data.amount : data.amount;

    const entry = await prisma.$transaction(async (tx) => {
        const customer = await lockCustomer(tx, id);
        if (!customer.is_active) throw new AppError('Customer is deleted. Restore the customer first.', 400);

        const items = productItemsFrom(data) || [];
        await assertActiveProducts(tx, items.map(i => i.product_id));

        const existing = await tx.customerLedgerEntry.findMany({
            where: { customer_id: id },
            select: { id: true, entry_date: true, signed_amount: true }
        });

        const candidate = { id: Number.MAX_SAFE_INTEGER, entry_date: toDbDate(entryDate), signed_amount: signed };
        // Excess = this entry takes the ledger lower than it already went (a credit never does, so a customer
        // holding an advance can still take goods on credit, and each extra payment on an advance is excess again).
        const isExcess = ledgerFloor([...existing, candidate]) < ledgerFloor(existing);
        if (isExcess && !data.allow_excess) {
            throw new AppError('Payment exceeds the amount owed by this customer', 400);
        }

        const created = await tx.customerLedgerEntry.create({
            data: {
                customer_id: id,
                type: data.type,
                signed_amount: signed,
                payment_mode: data.payment_mode || null,
                note: data.note || null,
                entry_date: toDbDate(entryDate),
                created_by: req.user.id,
                ...productLinks(items)
            },
            include: ENTRY_INCLUDE
        });

        await createAuditLog({
            userId: req.user.id,
            action: AUDIT_ACTIONS.LEDGER_ENTRY_CREATED,
            tableName: 'customer_ledger_entries',
            recordId: created.id,
            newValues: {
                customer_id: id,
                type: data.type,
                amount: data.amount,
                payment_mode: data.payment_mode || null,
                product_ids: items.map(i => i.product_id),
                products: items.map(i => ({ product_id: i.product_id, quantity: i.quantity ?? null })),
                entry_date: entryDate,
                ...(isExcess && { excess_kept_as_advance: true })
            },
            ipAddress: req.ip,
            tx
        });

        return created;
    }, { timeout: DB_TRANSACTION_TIMEOUT_MS });

    res.status(201).json(formatEntry(entry));
});

/**
 * Loads an entry that may still be changed: it must belong to the customer and be a live PAYMENT,
 * CREDIT_GIVEN or OPENING entry. Legacy REVERSAL rows, and entries that an old reversal already
 * cancelled, are history and stay as they are.
 */
const loadChangeableEntry = async (tx, customerId, entryId) => {
    const entry = await tx.customerLedgerEntry.findUnique({
        where: { id: entryId },
        include: { products: { select: { product_id: true, quantity: true } } }
    });
    if (!entry || entry.customer_id !== customerId) throw new AppError('Ledger entry not found', 404);
    if (entry.type === LEDGER_TYPES.REVERSAL) throw new AppError('Reversal entries are history and cannot be changed', 400);

    const reversal = await tx.customerLedgerEntry.findFirst({ where: { reverses_entry_id: entry.id }, select: { id: true } });
    if (reversal) throw new AppError('This entry was already reversed, so it can no longer be changed', 400);
    return entry;
};

const entrySnapshot = (e) => ({
    type: e.type,
    amount: Math.abs(Number(e.signed_amount)),
    payment_mode: e.payment_mode,
    note: e.note,
    entry_date: toDateString(e.entry_date),
    product_ids: (e.products || []).map(p => p.product_id),
    products: (e.products || []).map(p => ({ product_id: p.product_id, quantity: p.quantity == null ? null : Number(p.quantity) }))
});

/** What a failed balance check means for this entry type, in words the person editing can act on. */
const NEGATIVE_BALANCE_MESSAGE = {
    [LEDGER_TYPES.PAYMENT]: 'Payment exceeds the amount owed by this customer',
    default: 'This change would leave a payment larger than the amount owed at that date. Adjust or delete that payment first.'
};
const negativeBalanceMessage = (type) => NEGATIVE_BALANCE_MESSAGE[type] || NEGATIVE_BALANCE_MESSAGE.default;

const updateLedgerEntry = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'Customer ID');
    const entryId = parseId(req.params.entryId, 'Entry ID');
    const data = validate(schemas.updateLedgerEntry, req, res);
    if (!data) return;

    if (data.entry_date && data.entry_date > getIndiaDate()) throw new AppError('Entry date cannot be in the future', 400);

    const updated = await prisma.$transaction(async (tx) => {
        const customer = await lockCustomer(tx, id);
        if (!customer.is_active) throw new AppError('Customer is deleted. Restore the customer first.', 400);

        const entry = await loadChangeableEntry(tx, id, entryId);
        const isPayment = entry.type === LEDGER_TYPES.PAYMENT;
        if (!isPayment && data.payment_mode !== undefined) throw new AppError('Payment mode applies to payments only', 400);
        const items = productItemsFrom(data);
        if (isPayment && items !== undefined) throw new AppError('Products apply to credits, not payments', 400);
        if (!isPayment && data.allow_excess) throw new AppError('Excess amount applies to payments only', 400);

        const before = entrySnapshot(entry); // taken first so the audit trail always shows the true old values

        const changes = {};
        if (data.amount !== undefined) changes.signed_amount = isPayment ? -data.amount : data.amount;
        if (data.entry_date !== undefined) changes.entry_date = toDbDate(data.entry_date);
        if (data.payment_mode !== undefined) changes.payment_mode = data.payment_mode;
        if ('note' in data) changes.note = data.note || null;

        // Products already on the entry stay allowed even if the product was switched off since;
        // only products being newly added have to be active.
        if (items !== undefined) {
            const already = new Set(before.product_ids);
            await assertActiveProducts(tx, items.map(i => i.product_id).filter(pid => !already.has(pid)));
            changes.products = { deleteMany: {}, create: linkRows(items) };
        }

        // The ledger may not go further below zero than it already was — unless a payment is being
        // edited with allow_excess, i.e. the caller confirmed the extra is kept as an advance.
        const all = await tx.customerLedgerEntry.findMany({
            where: { customer_id: id },
            select: { id: true, entry_date: true, signed_amount: true }
        });
        const after = all.map(e => (e.id === entryId ? { ...e, ...changes } : e));
        const confirmedExcess = isPayment && data.allow_excess;
        if (!confirmedExcess && ledgerFloor(after) < ledgerFloor(all)) throw new AppError(negativeBalanceMessage(entry.type), 400);

        const result = await tx.customerLedgerEntry.update({ where: { id: entryId }, data: changes, include: ENTRY_INCLUDE });

        await createAuditLog({
            userId: req.user.id,
            action: AUDIT_ACTIONS.LEDGER_ENTRY_UPDATED,
            tableName: 'customer_ledger_entries',
            recordId: entryId,
            oldValues: { customer_id: id, ...before },
            newValues: { customer_id: id, ...entrySnapshot(result) },
            ipAddress: req.ip,
            tx
        });

        return result;
    }, { timeout: DB_TRANSACTION_TIMEOUT_MS });

    res.status(200).json(formatEntry(updated));
});

const deleteLedgerEntry = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'Customer ID');
    const entryId = parseId(req.params.entryId, 'Entry ID');

    await prisma.$transaction(async (tx) => {
        const customer = await lockCustomer(tx, id);
        if (!customer.is_active) throw new AppError('Customer is deleted. Restore the customer first.', 400);

        const entry = await loadChangeableEntry(tx, id, entryId);

        // Removing money owed (a credit or the opening balance) can leave a later payment larger than
        // what was owed at that date; removing a payment only ever raises the balance, so it always passes.
        const all = await tx.customerLedgerEntry.findMany({
            where: { customer_id: id },
            select: { id: true, entry_date: true, signed_amount: true }
        });
        if (ledgerFloor(all.filter(e => e.id !== entryId)) < ledgerFloor(all)) {
            throw new AppError('Cannot delete: a later payment would then be larger than the amount owed. Adjust or delete that payment first.', 400);
        }

        // Product links go with the entry (ON DELETE CASCADE).
        await tx.customerLedgerEntry.delete({ where: { id: entryId } });

        await createAuditLog({
            userId: req.user.id,
            action: AUDIT_ACTIONS.LEDGER_ENTRY_DELETED,
            tableName: 'customer_ledger_entries',
            recordId: entryId,
            oldValues: { customer_id: id, created_by: entry.created_by, ...entrySnapshot(entry) },
            ipAddress: req.ip,
            tx
        });
    }, { timeout: DB_TRANSACTION_TIMEOUT_MS });

    res.status(200).json({ message: 'Entry deleted' });
});

module.exports = {
    getCustomers,
    getDailySummary,
    getCustomerReport,
    createCustomer,
    reorderCustomers,
    updateCustomer,
    deleteCustomer,
    restoreCustomer,
    getCustomerLedger,
    createLedgerEntry,
    updateLedgerEntry,
    deleteLedgerEntry
};
