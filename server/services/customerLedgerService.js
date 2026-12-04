/**
 * customerLedgerService.js — Shared customer-ledger helpers and the single code path that records
 * a ledger entry. Used by the admin controller (customers.controller.js) and the salesperson
 * controller (sales-credit.controller.js), so both enforce the same balance rules.
 */

const AppError = require('../utils/AppError');
const { LEDGER_TYPES } = require('../utils/constants');
const { createAuditLog, AUDIT_ACTIONS } = require('../utils/auditLog');
const { ledgerFloor, withRunningBalance, sumBalance } = require('../utils/customerLedger');
const { parsePaging, buildPagination } = require('../utils/pagination');
const { parseLedgerFilters, applyLedgerFilters, buildFilterOptions } = require('../utils/ledgerFilters');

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

/**
 * Records one CREDIT_GIVEN / PAYMENT entry for a customer in a single transaction (customer row locked,
 * balance rule checked, audit row written atomically). The caller decides the policy:
 *   entryDate         — YYYY-MM-DD, already validated by the caller
 *   allowExcess       — whether a payment may exceed what is owed (kept as an advance)
 *   duplicateWindowMs — when set, an identical entry by the same user within this window is refused
 *   source            — tag stored in the audit trail ('admin' | 'salesperson')
 * `tx` is the open transaction client.
 */
const recordLedgerEntry = async (tx, { customerId, data, entryDate, allowExcess = false, duplicateWindowMs = 0, source, user, ip }) => {
    const customer = await lockCustomer(tx, customerId);
    if (!customer.is_active) throw new AppError('Customer is deleted. Restore the customer first.', 400);

    const signed = data.type === LEDGER_TYPES.PAYMENT ? -data.amount : data.amount;
    const items = productItemsFrom(data) || [];
    await assertActiveProducts(tx, items.map(i => i.product_id));

    const existing = await tx.customerLedgerEntry.findMany({
        where: { customer_id: customerId },
        select: { id: true, entry_date: true, signed_amount: true, type: true, created_by: true, created_at: true }
    });

    if (duplicateWindowMs > 0) {
        const since = Date.now() - duplicateWindowMs;
        const duplicate = existing.some(e => e.created_by === user.id && e.type === data.type
            && Number(e.signed_amount) === signed && new Date(e.created_at).getTime() >= since);
        if (duplicate) throw new AppError('You just recorded this same entry. Please check the ledger before adding it again.', 409);
    }

    const candidate = { id: Number.MAX_SAFE_INTEGER, entry_date: toDbDate(entryDate), signed_amount: signed };
    // Excess = this entry takes the ledger lower than it already went (a credit never does, so a customer
    // holding an advance can still take goods on credit, and each extra payment on an advance is excess again).
    const isExcess = ledgerFloor([...existing, candidate]) < ledgerFloor(existing);
    if (isExcess && !allowExcess) throw new AppError('Payment exceeds the amount owed by this customer', 400);

    const created = await tx.customerLedgerEntry.create({
        data: {
            customer_id: customerId,
            type: data.type,
            signed_amount: signed,
            payment_mode: data.payment_mode || null,
            note: data.note || null,
            entry_date: toDbDate(entryDate),
            created_by: user.id,
            ...productLinks(items)
        },
        include: ENTRY_INCLUDE
    });

    await createAuditLog({
        userId: user.id,
        action: AUDIT_ACTIONS.LEDGER_ENTRY_CREATED,
        tableName: 'customer_ledger_entries',
        recordId: created.id,
        newValues: {
            customer_id: customerId,
            type: data.type,
            amount: data.amount,
            payment_mode: data.payment_mode || null,
            product_ids: items.map(i => i.product_id),
            products: items.map(i => ({ product_id: i.product_id, quantity: i.quantity ?? null })),
            entry_date: entryDate,
            source,
            ...(isExcess && { excess_kept_as_advance: true })
        },
        ipAddress: ip,
        tx
    });

    return created;
};

/** A customer's ledger page: balance, filtered newest-first entries with running balances, paging and filter options. */
const loadLedgerView = async (client, customerId, query) => {
    const paging = parsePaging(query);
    const filters = parseLedgerFilters(query);

    const customer = await client.customer.findUnique({ where: { id: customerId } });
    if (!customer) throw new AppError('Customer not found', 404);

    // Running balances depend on the whole history, so they are computed over every entry
    // first; filters and paging only narrow which rows are returned.
    const all = await client.customerLedgerEntry.findMany({
        where: { customer_id: customerId },
        include: ENTRY_INCLUDE
    });

    const reversedIds = new Set(all.filter(e => e.reverses_entry_id).map(e => e.reverses_entry_id));
    const matching = applyLedgerFilters(withRunningBalance(all).reverse(), filters); // newest first
    const pagination = buildPagination({ ...paging, total: matching.length });
    const pageRows = matching.slice((pagination.page - 1) * pagination.limit, pagination.page * pagination.limit);

    return {
        customer,
        balance: sumBalance(all),
        entries: pageRows.map(e => formatEntry(e, reversedIds)),
        pagination,
        entries_total: all.length,
        filter_options: buildFilterOptions(all)
    };
};

module.exports = {
    getIndiaDate, toDbDate, toDateString, ENTRY_INCLUDE, assertActiveProducts, productItemsFrom,
    linkRows, productLinks, formatEntry, lockCustomer, recordLedgerEntry, loadLedgerView
};
