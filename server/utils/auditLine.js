'use strict';

/**
 * One structured log line per audit record, for the Grafana dashboard: who changed what, the business date it belongs
 * to and the old and new values. Written only when Loki is on (the audit_log table stays the record of truth).
 * The same record decides whether Slack gets a card (utils/riskAlerts.js).
 */

const { AsyncLocalStorage } = require('async_hooks');
const prisma = require('../lib/prisma');
const logger = require('../config/logger');
const { AUDIT_MESSAGE } = require('../config/lokiTransport');
const { SYSTEM_USER_ID } = require('./constants');
const { refreshDailyTotals } = require('../services/dailyTotals');
const { alertsEnabled, alertRisk } = require('./errorAlerts');
const { riskOf, groupRisks } = require('./riskAlerts');
const { getIndiaDate } = require('./indiaDate');

// Lines of the transaction that is running, held until it commits.
const held = new AsyncLocalStorage();

const AUDIT_RESET = 'CUSTOMER_CREDIT_RESET';

// Recorded under the reserved system id when nobody was signed in.
const BY_SYSTEM = new Set(['AUTO_LOCKED', 'FAILED_LOGIN']);

const dayOf = (value) => (value ? new Date(value).toISOString().slice(0, 10) : undefined);

/** A failed lookup must not lose the line: it is then written with ids only. */
async function lookup(model, id, select) {
    if (id === undefined || id === null) return undefined;
    try {
        return (await prisma[model].findUnique({ where: { id: Number(id) }, select })) ?? undefined;
    } catch {
        return undefined;
    }
}

/** The records a line names: who did it and what it was done to. */
async function lookupNames({ userId, action, tableName, recordId, both, bySystem }) {
    const actor = bySystem ? undefined : await lookup('user', userId, { username: true, role: true });

    // A one-customer balance reset records the customer as the record itself
    const customerId = both.customer_id ?? (tableName === 'customers' || action === AUDIT_RESET ? recordId : undefined);
    const productId = both.product_id ?? (tableName === 'products' ? recordId : undefined);
    const accountId = tableName === 'users' ? recordId : undefined;
    const [customer, product, account, shift] = await Promise.all([
        lookup('customer', customerId, { name: true }),
        lookup('product', productId, { name: true }),
        lookup('user', accountId, { username: true, role: true }),
        lookup('shift', both.shift_id, { name: true })
    ]);
    return { actor, customerId, productId, customer, product, account, shift };
}

/** The business date the change belongs to, and whether it reaches into a past day. */
function dateFields(before, both) {
    const businessDate = dayOf(both.date ?? both.entry_date ?? both.effective_date);
    const previousDate = dayOf(before.entry_date ?? before.effective_date);
    return {
        ...(businessDate && { businessDate, pastDay: [businessDate, previousDate].some((d) => d && d < getIndiaDate()) }),
        ...(previousDate && previousDate !== businessDate && { previousDate }),
    };
}

/** Old and new amounts and prices, what changed, and the extras some actions carry. */
function valueFields(before, after, changed) {
    return {
        oldAmount: before.amount,
        newAmount: after.amount,
        oldSellingPrice: before.selling_price,
        newSellingPrice: after.selling_price,
        oldCostPrice: before.purchase_price,
        newCostPrice: after.purchase_price,
        ...(changed.length && { changed: changed.join(', ') }),
        ...(before.is_active === true && after.is_active === false && { deactivated: true }),
        ...(after.keys_updated && { settings: after.keys_updated.join(', ') }),
        reason: after.reason,
        ...(after.excess_kept_as_advance && { excess: true }),
        ...(after.unsubmitted_shifts?.length && { unsubmitted: after.unsubmitted_shifts.join(', ') }),
    };
}

/** The names on a line, falling back to what the record itself carries when a row is gone. */
function namedFields({ customerId, productId, customer, product, account, shift }, { tableName, before, after, both }) {
    return {
        customerId,
        customer: customer?.name ?? (tableName === 'customers' ? both.name : undefined),
        productId,
        product: product?.name ?? (tableName === 'products' ? both.name : undefined),
        account: account?.username ?? before.username ?? after.username ?? after.attempted_username,
        accountRole: account?.role ?? after.role,
        shift: shift?.name ?? after.shift_name,
    };
}

/** The fields of one line, taken from the values the audit record already holds. Mobile numbers are never copied. */
async function describe({ userId, action, tableName, recordId, oldValues, newValues, outcome }) {
    const before = oldValues ?? {};
    const after = newValues ?? {};
    const both = { ...before, ...after };

    const bySystem = userId === SYSTEM_USER_ID && BY_SYSTEM.has(action);
    const names = await lookupNames({ userId, action, tableName, recordId, both, bySystem });
    const { actor } = names;

    const changed = Object.keys(after).filter((key) => key in before && JSON.stringify(before[key]) !== JSON.stringify(after[key]));

    // Required here: auditLog imports this file.
    const { AUDIT_ACTIONS } = require('./auditLog');

    return {
        // The name from the fixed list, not the caller's string. CodeQL reads names such as PASSWORD_RESET as secrets.
        action: Object.values(AUDIT_ACTIONS).find((name) => name === action),
        user: actor?.username ?? (bySystem ? 'system' : undefined), // not `by`: a reserved word in LogQL
        role: actor?.role,
        userId,
        table: tableName,
        recordId: recordId ?? undefined,
        ...(outcome === 'FAILURE' && { outcome }),
        ...dateFields(before, both),
        ...namedFields(names, { tableName, before, after, both }),
        entryType: both.type && tableName === 'customer_ledger_entries' ? both.type : undefined,
        paymentMode: both.payment_mode ?? undefined,
        ...valueFields(before, after, changed),
        scope: after.scope,
        entriesDeleted: after.entries_deleted
    };
}

/** Logs the Loki line and returns the Slack card to send when the change is a risky one, else null. */
async function write(entry) {
    const line = await describe(entry);
    if (logger.shipsToLoki) logger.info(AUDIT_MESSAGE, line);
    const title = alertsEnabled && riskOf(entry.action, line);
    return title ? { title, details: line } : null;
}

const failed = (err) => {
    logger.warn(`Audit line failed: ${err.message}`);
    return null;
};

/** Writes the lines of one save, then sends its cards together so a bulk save can be grouped. */
function writeAll(entries) {
    if (logger.shipsToLoki) refreshDailyTotals();
    void Promise.all(entries.map((entry) => write(entry).catch(failed)))
        .then((risks) => groupRisks(risks.filter(Boolean)).forEach(({ title, details }) => void alertRisk(title, details)))
        .catch(failed);
}

/** Call once the audit record is saved. Never throws and never holds the request up. */
function auditLine(entry, { inTransaction = false } = {}) {
    if (!logger.shipsToLoki && !alertsEnabled) return;
    const queue = inTransaction ? held.getStore() : undefined;
    if (queue) {
        queue.push(entry);
        return;
    }
    writeAll([entry]);
}

/**
 * prisma.$transaction(fn, options), writing the audit lines made inside it only after it commits, so a rolled-back
 * change leaves none.
 */
async function auditedTransaction(fn, options) {
    const queue = [];
    const result = await held.run(queue, async () => prisma.$transaction(fn, options));
    if (queue.length) writeAll(queue);
    return result;
}

module.exports = { auditLine, auditedTransaction, describe };
