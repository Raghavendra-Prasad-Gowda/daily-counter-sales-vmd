/**
 * customers.controller.js — Customer credit ledger (admin only).
 *
 * Customers owe the shop money for goods taken on credit. The balance is never
 * stored: it is always SUM(signed_amount) over the customer's ledger entries,
 * so it carries forward automatically. Ledger entries are append-only; a
 * mistake is corrected with a REVERSAL entry, never an edit or delete.
 *
 * Every write that touches a customer's ledger first locks the customer row
 * (SELECT ... FOR UPDATE) so concurrent payments cannot overpay.
 */

const prisma = require('../lib/prisma');
const asyncHandler = require('../middleware/asyncHandler');
const AppError = require('../utils/AppError');
const { schemas, validate, parseId } = require('../utils/validate');
const { DB_TRANSACTION_TIMEOUT_MS, LEDGER_TYPES } = require('../utils/constants');
const { createAuditLog, AUDIT_ACTIONS } = require('../utils/auditLog');
const { toPaise, fromPaise, withRunningBalance, sumBalance, isLedgerNonNegative } = require('../utils/customerLedger');

const getIndiaDate = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const toDbDate = (yyyyMmDd) => new Date(`${yyyyMmDd}T00:00:00.000Z`);
const toDateString = (d) => new Date(d).toISOString().slice(0, 10);

const formatEntry = (e, reversedIds = new Set()) => ({
    id: e.id,
    type: e.type,
    amount: Math.abs(Number(e.signed_amount)),
    signed_amount: Number(e.signed_amount),
    payment_mode: e.payment_mode,
    note: e.note,
    product_id: e.product_id ?? null,
    product_name: e.product?.name ?? null,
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

    const customers = await prisma.customer.findMany({
        where: {
            ...(include_inactive !== 'true' && { is_active: true }),
            ...(search && { name: { contains: String(search), mode: 'insensitive' } })
        },
        orderBy: { name: 'asc' }
    });

    const sums = await prisma.customerLedgerEntry.groupBy({
        by: ['customer_id'],
        _sum: { signed_amount: true }
    });
    const balanceById = new Map(sums.map(s => [s.customer_id, toPaise(s._sum.signed_amount || 0)]));

    const rows = customers.map(c => ({
        ...c,
        balance: fromPaise(balanceById.get(c.id) || 0)
    }));
    const totalOutstanding = fromPaise(
        rows.filter(c => c.is_active).reduce((acc, c) => acc + toPaise(c.balance), 0)
    );

    res.status(200).json({ customers: rows, total_outstanding: totalOutstanding });
});

const createCustomer = asyncHandler(async (req, res) => {
    const data = validate(schemas.createCustomer, req, res);
    if (!data) return;

    const { name, mobile, opening_balance } = data;

    const customer = await prisma.$transaction(async (tx) => {
        await assertNameAvailable(tx, name);

        const created = await tx.customer.create({ data: { name, mobile: mobile || null } });

        if (opening_balance) {
            await tx.customerLedgerEntry.create({
                data: {
                    customer_id: created.id,
                    type: LEDGER_TYPES.OPENING,
                    signed_amount: opening_balance,
                    note: 'Opening balance',
                    entry_date: toDbDate(getIndiaDate()),
                    created_by: req.user.id
                }
            });
        }

        await createAuditLog({
            userId: req.user.id,
            action: AUDIT_ACTIONS.CUSTOMER_CREATED,
            tableName: 'customers',
            recordId: created.id,
            newValues: { name: created.name, mobile: created.mobile, opening_balance: opening_balance || 0 },
            ipAddress: req.ip,
            tx
        });

        return created;
    }, { timeout: DB_TRANSACTION_TIMEOUT_MS });

    res.status(201).json({ ...customer, balance: opening_balance || 0 });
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

    const customer = await prisma.customer.findUnique({ where: { id } });
    if (!customer) throw new AppError('Customer not found', 404);

    const entries = await prisma.customerLedgerEntry.findMany({
        where: { customer_id: id },
        include: { product: { select: { name: true } }, creator: { select: { username: true } } },
        orderBy: [{ entry_date: 'asc' }, { id: 'asc' }]
    });

    const reversedIds = new Set(entries.filter(e => e.reverses_entry_id).map(e => e.reverses_entry_id));
    const rows = withRunningBalance(entries).map(e => formatEntry(e, reversedIds));

    res.status(200).json({
        customer,
        balance: sumBalance(entries),
        entries: rows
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

        let product = null;
        if (data.product_id) {
            product = await tx.product.findUnique({ where: { id: data.product_id }, select: { id: true, name: true, is_active: true } });
            if (!product || !product.is_active) throw new AppError('Selected product is not available', 400);
        }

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
                product_id: product ? product.id : null,
                entry_date: toDbDate(entryDate),
                created_by: req.user.id
            },
            include: { product: { select: { name: true } }, creator: { select: { username: true } } }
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
                product_id: product ? product.id : null,
                entry_date: entryDate
            },
            ipAddress: req.ip,
            tx
        });

        return created;
    }, { timeout: DB_TRANSACTION_TIMEOUT_MS });

    res.status(201).json(formatEntry(entry));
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
    createCustomer,
    updateCustomer,
    deleteCustomer,
    restoreCustomer,
    getCustomerLedger,
    createLedgerEntry,
    reverseLedgerEntry
};
