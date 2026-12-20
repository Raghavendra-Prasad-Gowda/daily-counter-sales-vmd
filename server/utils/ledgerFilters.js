/**
 * ledgerFilters.js — Column filters for the customer ledger.
 *
 * Filters are applied AFTER running balances are computed over the full history,
 * so a filtered row still shows its true running balance.
 */

const AppError = require('./AppError');
const { toPaise } = require('./customerLedger');

const FILTER_TYPES = ['OPENING', 'CREDIT_GIVEN', 'PAYMENT', 'REVERSAL'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_SEARCH_LENGTH = 100;

const present = (v) => v !== undefined && v !== null && String(v).trim() !== '';

const parseDate = (value, label) => {
    const s = String(value).trim();
    // An impossible date such as 2026-13-45 gives an Invalid Date, whose toISOString() throws: check it first.
    const parsed = DATE_RE.test(s) ? new Date(`${s}T00:00:00.000Z`) : null;
    const valid = parsed !== null && !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === s;
    if (!valid) throw new AppError(`${label} must be a valid date (YYYY-MM-DD)`, 400);
    return s;
};

const parsePositiveInt = (value, label) => {
    const n = Number(value);
    if (!Number.isInteger(n) || n <= 0) throw new AppError(`${label} is invalid`, 400);
    return n;
};

const parseAmount = (value, label) => {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) throw new AppError(`${label} must be a number of 0 or more`, 400);
    return toPaise(n);
};

/** Reads the filter query params; throws 400 on any invalid value. Returns only the filters that are set. */
const parseLedgerFilters = (query = {}) => {
    const f = {};

    if (present(query.type)) {
        const type = String(query.type).trim();
        if (!FILTER_TYPES.includes(type)) throw new AppError('Type filter is invalid', 400);
        f.type = type;
    }
    if (present(query.from)) f.from = parseDate(query.from, 'From date');
    if (present(query.to)) f.to = parseDate(query.to, 'To date');
    if (f.from && f.to && f.from > f.to) throw new AppError('From date cannot be after To date', 400);

    if (present(query.product_id)) f.productId = parsePositiveInt(query.product_id, 'Product filter');
    if (present(query.created_by)) f.createdBy = parsePositiveInt(query.created_by, 'Added by filter');

    if (present(query.q)) f.q = String(query.q).trim().slice(0, MAX_SEARCH_LENGTH).toLowerCase();

    if (present(query.min_amount)) f.minPaise = parseAmount(query.min_amount, 'Minimum amount');
    if (present(query.max_amount)) f.maxPaise = parseAmount(query.max_amount, 'Maximum amount');
    if (f.minPaise !== undefined && f.maxPaise !== undefined && f.minPaise > f.maxPaise) {
        throw new AppError('Minimum amount cannot be more than the maximum', 400);
    }

    return f;
};

/** Keeps the entries matching every set filter. Amount filters compare the absolute amount. */
const applyLedgerFilters = (entries, f) =>
    entries.filter((e) => {
        if (f.type && e.type !== f.type) return false;

        const date = new Date(e.entry_date).toISOString().slice(0, 10);
        if (f.from && date < f.from) return false;
        if (f.to && date > f.to) return false;

        if (f.createdBy && e.created_by !== f.createdBy) return false;
        if (f.productId && !(e.products || []).some((p) => p.product_id === f.productId)) return false;
        if (f.q && !(e.note || '').toLowerCase().includes(f.q)) return false;

        const paise = Math.abs(toPaise(e.signed_amount));
        if (f.minPaise !== undefined && paise < f.minPaise) return false;
        if (f.maxPaise !== undefined && paise > f.maxPaise) return false;

        return true;
    });

const byName = (a, b) => a.name.localeCompare(b.name);

/** Dropdown values for the filter bar: only people and products that actually appear in this ledger. */
const buildFilterOptions = (entries) => {
    const users = new Map();
    const products = new Map();
    entries.forEach((e) => {
        if (!users.has(e.created_by)) users.set(e.created_by, { id: e.created_by, name: e.creator?.username ?? `User #${e.created_by}` });
        (e.products || []).forEach((p) => {
            if (!products.has(p.product_id)) products.set(p.product_id, { id: p.product_id, name: p.product?.name ?? `Product #${p.product_id}` });
        });
    });
    return { users: [...users.values()].sort(byName), products: [...products.values()].sort(byName) };
};

module.exports = { FILTER_TYPES, parseLedgerFilters, applyLedgerFilters, buildFilterOptions };
