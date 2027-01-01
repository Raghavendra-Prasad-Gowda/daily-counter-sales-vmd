'use strict';

/**
 * Which changes deserve a Slack card, so someone can check they are genuine. Every audit record is checked
 * (utils/auditLine.js); anything not listed here (normal daily entry) stays in the audit log only. Stock saves have no
 * audit record, so the inventory controller calls flagStockSave() for them.
 */

const prisma = require('../lib/prisma');
const logger = require('../config/logger');
const { alertRisk, alertsEnabled } = require('./errorAlerts');

const indiaToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
/** The day before an IST date string. */
const dayBefore = (date) => new Date(Date.parse(date) - 86_400_000).toISOString().slice(0, 10);

const always = (title) => () => title;
/** Reopening today is routine; only a past date is worth a card. */
const pastReopened = (title) => (d, today) => (d.businessDate < today ? title : null);
const money = (d) => (d.entryType === 'PAYMENT' ? 'Customer payment' : d.entryType === 'OPENING' ? 'Opening balance' : 'Customer credit');
/** `changed` is the audit line's comma separated list of fields whose value differs. */
const didChange = (d, ...keys) => (d.changed ?? '').split(', ').some((key) => keys.includes(key));

/** Credit or payment amounts from this many rupees get a card. LARGE_AMOUNT_ALERT overrides it; 0 turns it off. */
const largeAmount = () => {
    const set = process.env.LARGE_AMOUNT_ALERT?.trim();
    const value = set ? Number(set) : NaN;
    return value >= 0 ? value : 5000;
};

/** A new entry is routine unless it is old, big or more than the customer owed. One card names every reason. */
const newEntry = (d, today) => {
    const limit = largeAmount();
    const reasons = [
        d.businessDate < dayBefore(today) && 'backdated',
        limit > 0 && Number(d.newAmount) >= limit && 'large amount',
        d.excess && 'more than was owed'
    ].filter(Boolean);
    return reasons.length ? `${money(d)}: ${reasons.join(', ')}` : null;
};

const priceTitle = (d) => (
    Number(d.newSellingPrice) < Number(d.newCostPrice) ? 'Selling price set below cost price' : 'Product price changed'
);

const FAILED_SIGN_INS = 5;
const FAILED_WINDOW_MS = 10 * 60 * 1000;
const failures = new Map(); // account → times of recent failed sign-ins

/** True once, on the failure that makes it FAILED_SIGN_INS within the window for one account. */
function repeatedFailure(account, now = Date.now()) {
    for (const [key, times] of failures) {
        if (now - times[times.length - 1] >= FAILED_WINDOW_MS) failures.delete(key);
    }
    const key = String(account ?? 'unknown').toLowerCase();
    const recent = [...(failures.get(key) ?? []).filter((t) => now - t < FAILED_WINDOW_MS), now];
    failures.set(key, recent);
    return recent.length === FAILED_SIGN_INS;
}

const signInFailed = (d) => {
    if (d.reason === 'account_inactive') return 'Sign-in attempt on a deactivated account';
    return repeatedFailure(d.account) ? `${FAILED_SIGN_INS} failed sign-ins in 10 minutes` : null;
};

const rules = {
    FAILED_LOGIN: signInFailed,
    MFA_FAILED: signInFailed,
    LEDGER_ENTRY_CREATED: newEntry,
    // Only for the day that just ended: older days closed in a catch-up run are not news
    AUTO_LOCKED: (d, today) => (d.unsubmitted && d.businessDate === dayBefore(today) ? 'Shift not submitted before the auto-lock' : null),
    USER_REGISTERED: always('User account created'),
    USER_UPDATED: (d) => (d.changed ? 'User account changed' : null),
    USER_DELETED: always('User account deleted'),
    PASSWORD_RESET: always('User password reset'),
    PASSWORD_CHANGED: (d) => (d.role === 'admin' ? 'Admin password changed' : null),
    MFA_DISABLED: always('Two-step sign-in (MFA) turned off'),
    MFA_REQUIRED_UNSET: always('Two-step sign-in (MFA) no longer required'),
    SETTINGS_UPDATED: always('App settings changed'),
    RATE_CREATED: priceTitle,
    RATE_UPDATED: (d) => (
        d.oldSellingPrice !== d.newSellingPrice || d.oldCostPrice !== d.newCostPrice || d.previousDate
            ? priceTitle(d)
            : null
    ),
    RATE_DEACTIVATED: always('Product price removed'),
    PRODUCT_DELETED: always('Product removed'),
    PRODUCT_UPDATED: (d) => (d.deactivated ? 'Product removed' : null),
    CATEGORY_DELETED: always('Category and its products removed'),
    CATEGORY_UPDATED: (d) => (d.deactivated ? 'Category and its products removed' : null),
    DAY_UNLOCKED: pastReopened('Past day unlocked'),
    SHIFT_UNLOCKED: pastReopened('Past shift unlocked'),
    CUSTOMER_DELETED: always('Customer deleted'),
    CUSTOMER_CREDIT_RESET: always('Customer balances reset'),
    LEDGER_ENTRY_DELETED: (d) => `${money(d)} deleted`,
    // Notes, products and payment mode are not money: only amount and date edits are flagged.
    LEDGER_ENTRY_UPDATED: (d) => {
        if (didChange(d, 'amount')) return `${money(d)} amount changed`;
        return didChange(d, 'entry_date') ? `${money(d)} date changed` : null;
    }
};

/** The card title for a change that should be checked, otherwise null. */
function riskOf(action, details, today = indiaToday()) {
    return rules[action]?.(details, today) ?? null;
}

const GROUP_ABOVE = 3;

/**
 * Cards for the risky changes of one save: [{ title, details }]. A bulk entry with many of the same kind becomes one
 * card listing them, so it cannot bury the other alerts.
 */
function groupRisks(risks) {
    const byTitle = new Map();
    for (const risk of risks) byTitle.set(risk.title, [...(byTitle.get(risk.title) ?? []), risk]);
    return [...byTitle].flatMap(([title, group]) => {
        if (group.length <= GROUP_ABOVE) return group;
        const { user, role, businessDate } = group[0].details;
        const lines = group.map(({ details: d }) => (
            `${d.customer ?? d.product ?? `#${d.recordId}`}${d.newAmount === undefined ? '' : `: ₹${d.newAmount}`}`
        ));
        return [{ title: `${title} (${group.length} entries)`, details: { user, role, businessDate, lines } }];
    });
}

/** Stock brought in on one saved row, from whichever shift column it uses. */
const received = (row) => ['stock_5am', 'stock_12pm', 'stock_3pm', 'route_return']
    .reduce((sum, key) => sum + (Number(row[key]) || 0), 0);
const counted = (row) => `${received(row)}/${Number(row.night_stock) || 0}`;

/**
 * The card title and detail lines for a stock save, or null. `before` are the rows the same person had already saved
 * for the date, `after` the rows just written.
 */
function stockRiskOf({ before, after, date, finalize, names = new Map(), today = indiaToday() }) {
    const old = new Map(before.map((row) => [row.product_id, row]));
    const name = (row) => names.get(row.product_id) ?? `Product #${row.product_id}`;

    const overCounted = finalize ? after.filter((row) => Number(row.remaining) < 0) : [];
    if (overCounted.length) {
        return {
            title: 'Submitted stock shows more left than was available',
            lines: overCounted.map((row) => `${name(row)}: ${Number(row.night_stock)} left of ${Number(row.total_stock)}`)
        };
    }

    const edited = after.filter((row) => old.has(row.product_id) && counted(old.get(row.product_id)) !== counted(row));
    if (!edited.length) return null;
    const lines = edited.map((row) => {
        const was = old.get(row.product_id);
        return `${name(row)}: received ${received(was)} → ${received(row)}, left ${Number(was.night_stock) || 0} → ${Number(row.night_stock) || 0}`;
    });
    const total = (rows) => rows.reduce((sum, row) => sum + received(row), 0);
    const was = total(edited.map((row) => old.get(row.product_id)));
    const now = total(edited);
    if (was > 0 && now === 0) return { title: 'Saved stock received wiped', lines };
    if (now < was / 2) return { title: 'Stock received more than halved', lines };
    return date < dayBefore(today) ? { title: 'Stock changed for an older date', lines } : null;
}

/**
 * The rows already saved, read before a stock save so flagStockSave() can compare. Undefined while alerts are off or
 * if the lookup fails: it only feeds a card, so it must never fail the save.
 */
async function savedStock(date, userId) {
    if (!alertsEnabled) return undefined;
    try {
        return await prisma.dailyInventory.findMany({ where: { date, created_by: userId, is_system_row: false } });
    } catch (err) {
        logger.warn(`Stock lookup: ${err.message}`);
        return undefined;
    }
}

/** Call after the save and do not await it, so it can never delay or fail the change. */
async function flagStockSave({ before, after, date, finalize, userId, role, shift }) {
    if (!before) return;
    try {
        if (!stockRiskOf({ before, after, date, finalize })) return;
        const [products, user] = await Promise.all([
            prisma.product.findMany({ where: { id: { in: after.map((row) => row.product_id) } }, select: { id: true, name: true } }),
            prisma.user.findUnique({ where: { id: userId }, select: { username: true } })
        ]);
        const risk = stockRiskOf({ before, after, date, finalize, names: new Map(products.map((p) => [p.id, p.name])) });
        await alertRisk(risk.title, { user: user?.username, role, shift, businessDate: date, lines: risk.lines });
    } catch (err) {
        logger.warn(`Stock check: ${err.message}`);
    }
}

module.exports = { groupRisks, repeatedFailure, riskOf, stockRiskOf, savedStock, flagStockSave };
