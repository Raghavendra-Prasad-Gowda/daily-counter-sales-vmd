/**
 * bulkEntryService.js — Records many customers' credit or recovery entries in one transaction: all or none.
 *
 * Every row goes through recordLedgerEntry, so the balance rules and the audit trail are those of a single entry.
 * A refused row fails the whole batch; the error names the customer (`details.customer_id`) so the screen can mark it.
 */

const { auditedTransaction } = require('../utils/auditLine');
const AppError = require('../utils/AppError');
const { DB_TRANSACTION_TIMEOUT_MS, BULK_DUPLICATE_WINDOW_MS } = require('../utils/constants');
const { recordLedgerEntry, formatEntry } = require('./customerLedgerService');

const rowFailure = (customerId) => (err) => {
    if (!err.isOperational) throw err;
    const failure = new AppError(err.message, err.statusCode);
    failure.details = { customer_id: customerId };
    throw failure;
};

/**
 * @param {{type, entries}} data  the validated request body
 * @param {object} policy         entryDate, source, user, ip and anyDate, as for recordLedgerEntry
 * @returns the created entries, each with its customer_id, in the order they were sent
 */
const recordBulkEntries = (data, policy) => auditedTransaction(async (tx) => {
    const created = new Map();
    // Customer rows are locked in id order so two batches saved at once cannot deadlock each other.
    for (const row of [...data.entries].sort((a, b) => a.customer_id - b.customer_id)) {
        const { customer_id: customerId, allow_excess: allowExcess, ...fields } = row;
        const entry = await recordLedgerEntry(tx, {
            ...policy,
            customerId,
            data: { ...fields, type: data.type },
            allowExcess,
            duplicateWindowMs: BULK_DUPLICATE_WINDOW_MS
        }).catch(rowFailure(customerId));
        created.set(customerId, { ...formatEntry(entry), customer_id: customerId });
    }
    return data.entries.map((row) => created.get(row.customer_id));
}, { timeout: DB_TRANSACTION_TIMEOUT_MS });

module.exports = { recordBulkEntries };
