/**
 * customers.controller.js — Customer credit ledger (admin only).
 *
 * Customers owe the shop money for goods taken on credit. The balance is never
 * stored: it is always SUM(signed_amount) over the customer's ledger entries,
 * so it carries forward automatically. A mistake in a credit or the opening
 * balance is corrected with a REVERSAL entry. PAYMENT entries may instead be
 * edited or hard-deleted; every edit and delete is written to the audit log
 * with the old values, and may never take the balance below zero at any date.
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
const { toPaise, fromPaise, withRunningBalance, sumBalance, isLedgerNonNegative } = require('../utils/customerLedger');

const getIndiaDate = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const toDbDate = (yyyyMmDd) => new Date(`${yyyyMmDd}T00:00:00.000Z`);
const toDateString = (d) => new Date(d).toISOString().slice(0, 10);

// Relations loaded with every ledger entry so formatEntry can name the products and the creator.
const ENTRY_INCLUDE = {
    products: { include: { product: { select: { name: true } } } },
    creator: { select: { username: true } }
};

/** Returns the ids if every one is an active product; otherwise throws 400. */
const assertActiveProducts = async (tx, ids = []) => {
    if (ids.length === 0) return;
    const found = await tx.product.findMany({ where: { id: { in: ids }, is_active: true }, select: { id: true } });
    if (found.length !== ids.length) throw new AppError('One or more selected products are not available', 400);
};

const productLinks = (ids = []) => (ids.length ? { products: { create: ids.map(product_id => ({ product_id })) } } : {});

const formatEntry = (e, reversedIds = new Set()) => ({
    id: e.id,
    type: e.type,
    amount: Math.abs(Number(e.signed_amount)),
    signed_amount: Number(e.signed_amount),
    payment_mode: e.payment_mode,
    note: e.note,
    products: (e.products || []).map(p => ({ id: p.product_id, name: p.product?.name ?? null })),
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

const getCustomers = asyncHandler(async (req, res) => {
    const { search, include_inactive } = req.query;
    const paging = parsePaging(req.query);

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

    const total = await prisma.customer.count({ where });
    const pagination = buildPagination({ ...paging, total });

    const customers = await prisma.customer.findMany({
        where,
        include: { creator: { select: { username: true } } },
        orderBy: { name: 'asc' },
        skip: (pagination.page - 1) * pagination.limit,
        take: pagination.limit
    });

    // Balances for the rows on this page, and the outstanding total across ALL active customers.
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
        balance: fromPaise(balanceById.get(c.id) || 0)
    }));
    const totalOutstanding = fromPaise(activeSums.reduce((acc, s) => acc + toPaise(s._sum.signed_amount || 0), 0));

    res.status(200).json({ customers: rows, total_outstanding: totalOutstanding, pagination });
});

/**
 * Daily activity per customer: how much credit was given and how much was recovered on one day, and
 * what each customer owes as of the end of that day. Only customers with activity that day are listed.
 * Entries an old reversal cancelled are left out of the day's figures (they never really happened);
 * the balance still includes every entry, exactly as the ledger does.
 */
const getDailySummary = asyncHandler(async (req, res) => {
    const today = getIndiaDate();
    const raw = req.query.date;
    if (raw !== undefined && (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw))) {
        throw new AppError('Invalid date format. Use YYYY-MM-DD', 400);
    }
    const date = raw ? toDateString(parseDateParam(raw)) : today;
    if (date > today) throw new AppError('Date cannot be in the future', 400);
    const day = toDbDate(date);

    const dayEntries = await prisma.customerLedgerEntry.findMany({
        where: { entry_date: day, type: { in: [LEDGER_TYPES.CREDIT_GIVEN, LEDGER_TYPES.PAYMENT] } },
        select: { id: true, customer_id: true, type: true, signed_amount: true }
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
        const row = byCustomer.get(e.customer_id) || { credit: 0, recovered: 0 };
        const paise = Math.abs(toPaise(e.signed_amount));
        if (e.type === LEDGER_TYPES.PAYMENT) row.recovered += paise; else row.credit += paise;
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

    const rows = customers
        .map(c => ({
            customer_id: c.id,
            name: c.name,
            mobile: c.mobile,
            credit_given: fromPaise(byCustomer.get(c.id).credit),
            recovered: fromPaise(byCustomer.get(c.id).recovered),
            balance_owed: fromPaise(balanceById.get(c.id) || 0)
        }))
        .sort((a, b) => a.name.localeCompare(b.name));

    const sum = (key) => fromPaise(rows.reduce((acc, r) => acc + toPaise(r[key]), 0));
    res.status(200).json({
        date,
        rows,
        totals: { credit_given: sum('credit_given'), recovered: sum('recovered'), balance_owed: sum('balance_owed') },
        // Everything owed by all active customers at the end of that day, whether or not they had activity.
        total_outstanding: fromPaise(activeBalances.reduce((acc, b) => acc + toPaise(b._sum.signed_amount || 0), 0))
    });
});

const createCustomer = asyncHandler(async (req, res) => {
    const data = validate(schemas.createCustomer, req, res);
    if (!data) return;

    const { name, mobile, opening_balance, product_ids = [] } = data;

    const customer = await prisma.$transaction(async (tx) => {
        await assertNameAvailable(tx, name);
        await assertActiveProducts(tx, product_ids);

        const created = await tx.customer.create({
            data: { name, mobile: mobile || null, created_by: req.user.id },
            include: { creator: { select: { username: true } } }
        });

        if (opening_balance) {
            await tx.customerLedgerEntry.create({
                data: {
                    customer_id: created.id,
                    type: LEDGER_TYPES.OPENING,
                    signed_amount: opening_balance,
                    note: 'Opening balance',
                    entry_date: toDbDate(getIndiaDate()),
                    created_by: req.user.id,
                    ...productLinks(product_ids)
                }
            });
        }

        await createAuditLog({
            userId: req.user.id,
            action: AUDIT_ACTIONS.CUSTOMER_CREATED,
            tableName: 'customers',
            recordId: created.id,
            newValues: { name: created.name, mobile: created.mobile, opening_balance: opening_balance || 0, product_ids },
            ipAddress: req.ip,
            tx
        });

        return created;
    }, { timeout: DB_TRANSACTION_TIMEOUT_MS });

    const { creator, ...created } = customer;
    res.status(201).json({ ...created, created_by_name: creator?.username ?? null, balance: opening_balance || 0 });
});

const updateCustomer = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'Customer ID');
    const data = validate(schemas.updateCustomer, req, res);
    if (!data) return;

    const updated = await prisma.$transaction(async (tx) => {
        const existing = await lockCustomer(tx, id);

        const result = await tx.customer.update({
            where: { id },
            data: { mobile: data.mobile || null }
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
        if (balance !== 0) {
            throw new AppError(`Cannot delete: customer still owes ₹${balance.toFixed(2)}. Settle the balance first.`, 400);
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

        await assertActiveProducts(tx, data.product_ids);

        const existing = await tx.customerLedgerEntry.findMany({
            where: { customer_id: id },
            select: { id: true, entry_date: true, signed_amount: true }
        });

        const candidate = { id: Number.MAX_SAFE_INTEGER, entry_date: toDbDate(entryDate), signed_amount: signed };
        if (!isLedgerNonNegative([...existing, candidate])) {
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
                ...productLinks(data.product_ids)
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
                product_ids: data.product_ids || [],
                entry_date: entryDate
            },
            ipAddress: req.ip,
            tx
        });

        return created;
    }, { timeout: DB_TRANSACTION_TIMEOUT_MS });

    res.status(201).json(formatEntry(entry));
});

/** Loads a payment that may still be changed: it must belong to the customer, be a payment, and not be reversed. */
const loadChangeablePayment = async (tx, customerId, entryId) => {
    const entry = await tx.customerLedgerEntry.findUnique({ where: { id: entryId } });
    if (!entry || entry.customer_id !== customerId) throw new AppError('Ledger entry not found', 404);
    if (entry.type !== LEDGER_TYPES.PAYMENT) throw new AppError('Only payments can be edited or deleted', 400);

    const reversal = await tx.customerLedgerEntry.findFirst({ where: { reverses_entry_id: entry.id }, select: { id: true } });
    if (reversal) throw new AppError('This payment was already reversed, so it can no longer be changed', 400);
    return entry;
};

const paymentSnapshot = (e) => ({
    amount: Math.abs(Number(e.signed_amount)),
    payment_mode: e.payment_mode,
    note: e.note,
    entry_date: toDateString(e.entry_date)
});

const updateLedgerEntry = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'Customer ID');
    const entryId = parseId(req.params.entryId, 'Entry ID');
    const data = validate(schemas.updateLedgerEntry, req, res);
    if (!data) return;

    if (data.entry_date && data.entry_date > getIndiaDate()) throw new AppError('Entry date cannot be in the future', 400);

    const updated = await prisma.$transaction(async (tx) => {
        const customer = await lockCustomer(tx, id);
        if (!customer.is_active) throw new AppError('Customer is deleted. Restore the customer first.', 400);

        const entry = await loadChangeablePayment(tx, id, entryId);
        const before = paymentSnapshot(entry); // taken first so the audit trail always shows the true old values

        const changes = {};
        if (data.amount !== undefined) changes.signed_amount = -data.amount;
        if (data.entry_date !== undefined) changes.entry_date = toDbDate(data.entry_date);
        if (data.payment_mode !== undefined) changes.payment_mode = data.payment_mode;
        if ('note' in data) changes.note = data.note || null;

        // The edited payment must still never take the balance below zero at any point in time.
        const all = await tx.customerLedgerEntry.findMany({
            where: { customer_id: id },
            select: { id: true, entry_date: true, signed_amount: true }
        });
        const after = all.map(e => (e.id === entryId ? { ...e, ...changes } : e));
        if (!isLedgerNonNegative(after)) throw new AppError('Payment exceeds the amount owed by this customer', 400);

        const result = await tx.customerLedgerEntry.update({ where: { id: entryId }, data: changes, include: ENTRY_INCLUDE });

        await createAuditLog({
            userId: req.user.id,
            action: AUDIT_ACTIONS.LEDGER_ENTRY_UPDATED,
            tableName: 'customer_ledger_entries',
            recordId: entryId,
            oldValues: { customer_id: id, ...before },
            newValues: { customer_id: id, ...paymentSnapshot(result) },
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

        const entry = await loadChangeablePayment(tx, id, entryId);

        // Removing a payment only ever raises the balance owed, so it can never make the ledger negative.
        await tx.customerLedgerEntry.delete({ where: { id: entryId } });

        await createAuditLog({
            userId: req.user.id,
            action: AUDIT_ACTIONS.LEDGER_ENTRY_DELETED,
            tableName: 'customer_ledger_entries',
            recordId: entryId,
            oldValues: { customer_id: id, created_by: entry.created_by, ...paymentSnapshot(entry) },
            ipAddress: req.ip,
            tx
        });
    }, { timeout: DB_TRANSACTION_TIMEOUT_MS });

    res.status(200).json({ message: 'Payment deleted' });
});

const reverseLedgerEntry = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'Customer ID');
    const entryId = parseId(req.params.entryId, 'Entry ID');
    const data = validate(schemas.reverseLedgerEntry, req, res);
    if (!data) return;

    const reversal = await prisma.$transaction(async (tx) => {
        const customer = await lockCustomer(tx, id);
        if (!customer.is_active) throw new AppError('Customer is deleted. Restore the customer first.', 400);

        const original = await tx.customerLedgerEntry.findUnique({ where: { id: entryId } });
        if (!original || original.customer_id !== id) throw new AppError('Ledger entry not found', 404);
        if (original.type === LEDGER_TYPES.REVERSAL) throw new AppError('A reversal entry cannot be reversed', 400);
        if (original.type === LEDGER_TYPES.PAYMENT) throw new AppError('Payments are edited or deleted, not reversed', 400);

        const alreadyReversed = await tx.customerLedgerEntry.findFirst({
            where: { reverses_entry_id: entryId },
            select: { id: true }
        });
        if (alreadyReversed) throw new AppError('This entry has already been reversed', 400);

        const existing = await tx.customerLedgerEntry.findMany({
            where: { customer_id: id },
            select: { id: true, entry_date: true, signed_amount: true }
        });

        const today = getIndiaDate();
        const signed = -Number(original.signed_amount);
        const candidate = { id: Number.MAX_SAFE_INTEGER, entry_date: toDbDate(today), signed_amount: signed };
        if (!isLedgerNonNegative([...existing, candidate])) {
            throw new AppError('Cannot reverse: the balance would go below zero', 400);
        }

        const created = await tx.customerLedgerEntry.create({
            data: {
                customer_id: id,
                type: LEDGER_TYPES.REVERSAL,
                signed_amount: signed,
                note: data.note || `Reversal of entry #${entryId}`,
                entry_date: toDbDate(today),
                reverses_entry_id: entryId,
                created_by: req.user.id
            }
        });

        await createAuditLog({
            userId: req.user.id,
            action: AUDIT_ACTIONS.LEDGER_ENTRY_REVERSED,
            tableName: 'customer_ledger_entries',
            recordId: created.id,
            oldValues: { reversed_entry_id: entryId, type: original.type, signed_amount: Number(original.signed_amount) },
            newValues: { customer_id: id, signed_amount: signed },
            ipAddress: req.ip,
            tx
        });

        return created;
    }, { timeout: DB_TRANSACTION_TIMEOUT_MS });

    res.status(201).json(formatEntry(reversal));
});

module.exports = {
    getCustomers,
    getDailySummary,
    createCustomer,
    updateCustomer,
    deleteCustomer,
    restoreCustomer,
    getCustomerLedger,
    createLedgerEntry,
    updateLedgerEntry,
    deleteLedgerEntry,
    reverseLedgerEntry
};
