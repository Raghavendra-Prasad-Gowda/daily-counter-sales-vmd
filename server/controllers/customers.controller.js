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
const { getIndiaDate } = require('../utils/indiaDate');
const asyncHandler = require('../middleware/asyncHandler');
const { auditedTransaction } = require('../utils/auditLine');
const AppError = require('../utils/AppError');
const { schemas, validate, parseId } = require('../utils/validate');
const { DB_TRANSACTION_TIMEOUT_MS, LEDGER_TYPES } = require('../utils/constants');
const { createAuditLog, AUDIT_ACTIONS } = require('../utils/auditLog');
const { toPaise, fromPaise, withRunningBalance, sumBalance } = require('../utils/customerLedger');

const { loadCustomerList } = require('../services/customerListService');
const { recordBulkEntries } = require('../services/bulkEntryService');
const { loadDailySummary, loadDailySummaryBySalesperson } = require('../services/dailySummaryService');
const { loadCreditReport, reportDate } = require('../services/creditReportService');
const {
    toDbDate, ENTRY_INCLUDE, formatEntry, lockCustomer, recordLedgerEntry, changeLedgerEntry,
    removeLedgerEntry, loadLedgerView
} = require('../services/customerLedgerService');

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
    res.status(200).json(await loadCustomerList(req.query));
});

const getDailySummary = asyncHandler(async (req, res) => {
    res.status(200).json(await loadDailySummary(req.query));
});

/** One day's customer credit split by salesperson (plus an Admin column), like the aggregated sales screen. */
const getDailySummaryBySalesperson = asyncHandler(async (req, res) => {
    res.status(200).json(await loadDailySummaryBySalesperson(req.query));
});

/**
 * Customer credit report: every credit given and payment recovered between two dates, optionally for one
 * "added by" person — who gave credit to whom (with products, quantities and note) and how much they recovered.
 * Totals cover the whole range; only the detailed rows are paged. (Query rules: services/creditReportService.js.)
 */
const getCustomerReport = asyncHandler(async (req, res) => {
    let createdBy;
    if (req.query.created_by !== undefined && req.query.created_by !== '') {
        createdBy = Number(req.query.created_by);
        if (!Number.isInteger(createdBy) || createdBy <= 0) throw new AppError('Added by filter is invalid', 400);
    }

    const report = await loadCreditReport(req.query, { createdBy, withPeople: true });

    // Everyone who has ever recorded a credit or payment — the "added by" dropdown.
    const creators = await prisma.customerLedgerEntry.groupBy({
        by: ['created_by'],
        where: { type: { in: [LEDGER_TYPES.CREDIT_GIVEN, LEDGER_TYPES.PAYMENT] } }
    });
    const users = creators.length
        ? await prisma.user.findMany({ where: { id: { in: creators.map(c => c.created_by) } }, select: { id: true, username: true }, orderBy: { username: 'asc' } })
        : [];

    res.status(200).json({
        ...report,
        created_by: createdBy ?? null,
        filter_options: { users: users.map(u => ({ id: u.id, name: u.username })) }
    });
});

/**
 * Customer statement (admin): one customer's ledger between two dates — opening balance (everything before
 * "from"), each entry in the range with its running balance, and the closing balance. Not paged: a statement
 * is read and printed as a whole. Opening, credit, payment and old reversal rows are all included, since each
 * moves the balance.
 */
const getCustomerStatement = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'Customer ID');
    const today = getIndiaDate();
    const from = reportDate(req.query.from, today, 'From date');
    const to = reportDate(req.query.to, today, 'To date');
    if (from > to) throw new AppError('From date cannot be after To date', 400);
    if (to > today) throw new AppError('Date cannot be in the future', 400);

    const customer = await prisma.customer.findUnique({ where: { id } });
    if (!customer) throw new AppError('Customer not found', 404);

    const all = await prisma.customerLedgerEntry.findMany({ where: { customer_id: id }, include: ENTRY_INCLUDE });
    const reversedIds = new Set(all.filter(e => e.reverses_entry_id).map(e => e.reverses_entry_id));
    const withBalance = withRunningBalance(all);
    const fromDay = toDbDate(from).getTime();
    const toDay = toDbDate(to).getTime();
    const before = withBalance.filter(e => new Date(e.entry_date).getTime() < fromDay);
    const inRange = withBalance.filter(e => { const t = new Date(e.entry_date).getTime(); return t >= fromDay && t <= toDay; });

    let credit = 0;
    let received = 0;
    inRange.forEach((e) => {
        const paise = toPaise(e.signed_amount);
        if (paise >= 0) credit += paise; else received += -paise;
    });

    res.status(200).json({
        customer: { id: customer.id, name: customer.name, mobile: customer.mobile, is_active: customer.is_active },
        from,
        to,
        opening_balance: sumBalance(before),
        entries: inRange.map(e => formatEntry(e, reversedIds)),
        totals: { credit_given: fromPaise(credit), received: fromPaise(received), entries: inRange.length },
        closing_balance: sumBalance([...before, ...inRange])
    });
});

const createCustomer = asyncHandler(async (req, res) => {
    const data = validate(schemas.createCustomer, req, res);
    if (!data) return;

    const { name, mobile } = data;

    const customer = await auditedTransaction(async (tx) => {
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

    await auditedTransaction(async (tx) => {
        const existing = await tx.customer.findMany({
            where: { id: { in: customerIds } },
            select: { id: true, display_order: true }
        });
        if (existing.length !== customerIds.length) throw new AppError('One or more customers were not found', 404);

        const slots = existing.map(c => c.display_order).sort((a, b) => a - b);
        const currentById = new Map(existing.map(c => [c.id, c.display_order]));
        for (let i = 0; i < customerIds.length; i++) {
            // Only rows whose position actually changes are written (a long list with one move is a handful of updates).
            if (currentById.get(customerIds[i]) === slots[i]) continue;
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

    const updated = await auditedTransaction(async (tx) => {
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

    const result = await auditedTransaction(async (tx) => {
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

    const result = await auditedTransaction(async (tx) => {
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

/**
 * Super admin only: permanently delete every ledger entry of one customer, or of every customer
 * (inactive ones included), leaving the balance at zero. The customers themselves are kept.
 */
const resetCredit = asyncHandler(async (req, res) => {
    const data = validate(schemas.resetCustomerCredit, req, res);
    if (!data) return;

    const result = await auditedTransaction(async (tx) => {
        // Row locks stop an entry being recorded between reading the totals and deleting.
        if (data.all) await tx.$queryRaw`SELECT id FROM customers FOR UPDATE`;
        else await lockCustomer(tx, data.customer_id);

        const where = data.all ? {} : { customer_id: data.customer_id };
        const entries = await tx.customerLedgerEntry.findMany({ where, select: { customer_id: true, signed_amount: true } });
        const byCustomer = new Map();
        for (const e of entries) byCustomer.set(e.customer_id, [...(byCustomer.get(e.customer_id) || []), e]);

        const { count } = await tx.customerLedgerEntry.deleteMany({ where });

        await createAuditLog({
            userId: req.user.id,
            action: AUDIT_ACTIONS.CUSTOMER_CREDIT_RESET,
            tableName: 'customer_ledger_entries',
            recordId: data.all ? null : data.customer_id,
            oldValues: {
                customers: [...byCustomer].map(([id, rows]) => ({ customer_id: id, entries: rows.length, balance: sumBalance(rows) }))
            },
            newValues: { scope: data.all ? 'all' : 'customer', entries_deleted: count },
            ipAddress: req.ip,
            tx
        });

        return { customers_reset: byCustomer.size, entries_deleted: count };
    }, { timeout: DB_TRANSACTION_TIMEOUT_MS });

    res.status(200).json(result);
});

const getCustomerLedger = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'Customer ID');
    res.status(200).json(await loadLedgerView(prisma, id, req.query));
});

const createLedgerEntry = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'Customer ID');
    const data = validate(schemas.createLedgerEntry, req, res);
    if (!data) return;

    const entryDate = data.entry_date || getIndiaDate();
    if (entryDate > getIndiaDate()) throw new AppError('Entry date cannot be in the future', 400);

    const entry = await auditedTransaction(
        (tx) => recordLedgerEntry(tx, {
            customerId: id, data, entryDate, allowExcess: data.allow_excess, anyDate: true, source: 'admin', user: req.user, ip: req.ip
        }),
        { timeout: DB_TRANSACTION_TIMEOUT_MS }
    );

    res.status(201).json(formatEntry(entry));
});

const createBulkLedgerEntries = asyncHandler(async (req, res) => {
    const data = validate(schemas.bulkLedgerEntries, req, res);
    if (!data) return;

    const entryDate = data.entry_date || getIndiaDate();
    if (entryDate > getIndiaDate()) throw new AppError('Entry date cannot be in the future', 400);

    const entries = await recordBulkEntries(data, { entryDate, anyDate: true, source: 'admin', user: req.user, ip: req.ip });
    res.status(201).json({ entries });
});

const updateLedgerEntry = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'Customer ID');
    const entryId = parseId(req.params.entryId, 'Entry ID');
    const data = validate(schemas.updateLedgerEntry, req, res);
    if (!data) return;

    if (data.entry_date && data.entry_date > getIndiaDate()) throw new AppError('Entry date cannot be in the future', 400);

    const updated = await auditedTransaction(
        (tx) => changeLedgerEntry(tx, { customerId: id, entryId, data, anyDate: true, user: req.user, ip: req.ip }),
        { timeout: DB_TRANSACTION_TIMEOUT_MS }
    );

    res.status(200).json(formatEntry(updated));
});

const deleteLedgerEntry = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'Customer ID');
    const entryId = parseId(req.params.entryId, 'Entry ID');

    await auditedTransaction(
        (tx) => removeLedgerEntry(tx, { customerId: id, entryId, user: req.user, ip: req.ip }),
        { timeout: DB_TRANSACTION_TIMEOUT_MS }
    );

    res.status(200).json({ message: 'Entry deleted' });
});

module.exports = {
    getCustomers,
    getDailySummary,
    getDailySummaryBySalesperson,
    getCustomerReport,
    getCustomerStatement,
    createCustomer,
    reorderCustomers,
    updateCustomer,
    deleteCustomer,
    restoreCustomer,
    getCustomerLedger,
    createLedgerEntry,
    createBulkLedgerEntries,
    updateLedgerEntry,
    deleteLedgerEntry,
    resetCredit
};
