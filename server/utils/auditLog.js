/**
 * auditLog.js — Centralised audit logging utility.
 *
 * Every write operation in the application (create, update, delete, lock,
 * password changes, etc.) must call createAuditLog() so that super admins
 * have a complete, immutable history of who did what and when.
 *
 * Enterprise rules enforced here:
 *  - Audit records are INSERT-only. No code may UPDATE or DELETE from audit_log.
 *  - Passwords and password hashes are never included in old_values / new_values.
 *  - ip_address is captured from req.ip on every write.
 *  - outcome is either 'SUCCESS' (default) — failures never reach this point
 *    because asyncHandler surfaces them before a log could be written.
 *  - When called with a Prisma transaction client (tx), the audit write is
 *    atomic with the business operation. If the transaction rolls back, the
 *    audit record also rolls back (no phantom logs for failed operations).
 *  - When called without tx, the write uses the singleton prisma client and
 *    runs independently after the business operation succeeds.
 */

const prisma = require('../lib/prisma');
const { auditLine } = require('./auditLine');

/**
 * Write a single audit log entry.
 *
 * @param {object} opts
 * @param {number}      opts.userId      - ID of the user performing the action
 * @param {string}      opts.action      - Action constant (e.g. 'LOGIN', 'UPDATE', 'LOCK_DAY')
 * @param {string}      opts.tableName   - DB table affected (e.g. 'users', 'products')
 * @param {number|null} [opts.recordId]  - PK of the affected row (null for bulk/system ops)
 * @param {object|null} [opts.oldValues] - State before the change (omit password fields)
 * @param {object|null} [opts.newValues] - State after the change  (omit password fields)
 * @param {string|null} [opts.ipAddress] - req.ip from the HTTP request
 * @param {string}      [opts.outcome]   - 'SUCCESS' (default)
 * @param {object|null} [opts.tx]        - Prisma transaction client (pass when inside $transaction)
 * @returns {Promise<void>} — fire-and-forget; caller does not need the return value
 */
const createAuditLog = async ({
    userId,
    action,
    tableName,
    recordId = null,
    oldValues = null,
    newValues = null,
    ipAddress = null,
    outcome = 'SUCCESS',
    tx = null
}) => {
    const client = tx || prisma;

    await client.auditLog.create({
        data: {
            user_id: userId,
            action,
            table_name: tableName,
            record_id: recordId ? Number(recordId) : null,
            old_values: oldValues ? JSON.stringify(oldValues) : null,
            new_values: newValues ? JSON.stringify(newValues) : null,
            ip_address: ipAddress || null,
            outcome
        }
    });

    auditLine({ userId, action, tableName, recordId, oldValues, newValues, outcome }, { inTransaction: Boolean(tx) });
};

/**
 * Action constants — use these everywhere instead of raw strings.
 * Grouping makes filtering in the UI predictable and avoids typos.
 */
const AUDIT_ACTIONS = {
    // Auth
    LOGIN:               'LOGIN',
    FAILED_LOGIN:        'FAILED_LOGIN',
    LOGOUT:              'LOGOUT',
    USER_REGISTERED:     'USER_REGISTERED',
    MFA_ENABLED:         'MFA_ENABLED',
    MFA_DISABLED:        'MFA_DISABLED',
    MFA_FAILED:          'MFA_FAILED',
    MFA_REQUIRED_SET:    'MFA_REQUIRED_SET',
    MFA_REQUIRED_UNSET:  'MFA_REQUIRED_UNSET',

    // User management
    USER_UPDATED:        'USER_UPDATED',
    USER_DELETED:        'USER_DELETED',
    PASSWORD_RESET:      'PASSWORD_RESET',

    // Self-service settings
    PROFILE_UPDATED:     'PROFILE_UPDATED',
    PASSWORD_CHANGED:    'PASSWORD_CHANGED',
    SETTINGS_UPDATED:    'SETTINGS_UPDATED',

    // Products
    PRODUCT_CREATED:     'PRODUCT_CREATED',
    PRODUCT_UPDATED:     'PRODUCT_UPDATED',
    PRODUCT_DELETED:     'PRODUCT_DELETED',
    PRODUCT_REORDERED:   'PRODUCT_REORDERED',

    // Categories
    CATEGORY_CREATED:    'CATEGORY_CREATED',
    CATEGORY_UPDATED:    'CATEGORY_UPDATED',
    CATEGORY_DELETED:    'CATEGORY_DELETED',
    CATEGORY_REORDERED:  'CATEGORY_REORDERED',

    // Rates
    RATE_CREATED:        'RATE_CREATED',
    RATE_UPDATED:        'RATE_UPDATED',
    RATE_DEACTIVATED:    'RATE_DEACTIVATED',

    // Inventory locks
    DAY_LOCKED:          'DAY_LOCKED',
    DAY_UNLOCKED:        'DAY_UNLOCKED',
    AUTO_LOCKED:         'AUTO_LOCKED',

    // Shift locks
    SHIFT_LOCKED:        'SHIFT_LOCKED',
    SHIFT_UNLOCKED:      'SHIFT_UNLOCKED',

    // Inventory
    SHIFT_FINALIZED:     'SHIFT_FINALIZED',

    // Customer ledger
    CUSTOMER_CREATED:       'CUSTOMER_CREATED',
    CUSTOMER_UPDATED:       'CUSTOMER_UPDATED',
    CUSTOMER_DELETED:       'CUSTOMER_DELETED',
    CUSTOMER_RESTORED:      'CUSTOMER_RESTORED',
    CUSTOMER_REORDERED:     'CUSTOMER_REORDERED',
    CUSTOMER_CREDIT_RESET:  'CUSTOMER_CREDIT_RESET',
    LEDGER_ENTRY_CREATED:   'LEDGER_ENTRY_CREATED',
    LEDGER_ENTRY_REVERSED:  'LEDGER_ENTRY_REVERSED', // legacy: no longer written, kept so old audit rows keep their name
    LEDGER_ENTRY_UPDATED:   'LEDGER_ENTRY_UPDATED',
    LEDGER_ENTRY_DELETED:   'LEDGER_ENTRY_DELETED'
};

module.exports = { createAuditLog, AUDIT_ACTIONS };
