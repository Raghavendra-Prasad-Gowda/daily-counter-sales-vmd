/**
 * customerLedger.js — Pure helpers for the customer credit ledger.
 *
 * Money is handled in integer paise to avoid floating-point drift.
 * Sign convention: positive signed_amount = customer owes us more
 * (OPENING, CREDIT_GIVEN); negative = customer owes us less (PAYMENT).
 * A REVERSAL carries the opposite sign of the entry it cancels.
 */

const toPaise = (value) => Math.round(Number(value) * 100);
const fromPaise = (paise) => paise / 100;

/** Sort ledger entries chronologically (entry_date, then id). */
const sortEntries = (entries) =>
    [...entries].sort((a, b) => {
        const da = new Date(a.entry_date).getTime();
        const db = new Date(b.entry_date).getTime();
        return da !== db ? da - db : a.id - b.id;
    });

/** Adds running_balance (rupees) to each entry, in chronological order. */
const withRunningBalance = (entries) => {
    let running = 0;
    return sortEntries(entries).map((e) => {
        running += toPaise(e.signed_amount);
        return { ...e, running_balance: fromPaise(running) };
    });
};

/** Sum of signed amounts in rupees. */
const sumBalance = (entries) => fromPaise(entries.reduce((acc, e) => acc + toPaise(e.signed_amount), 0));

/**
 * True when the running balance never drops below zero at any point in time.
 * Used to block overpayment, including backdated payments and reversals.
 */
const isLedgerNonNegative = (entries) => {
    let running = 0;
    for (const e of sortEntries(entries)) {
        running += toPaise(e.signed_amount);
        if (running < 0) return false;
    }
    return true;
};

module.exports = { toPaise, fromPaise, sortEntries, withRunningBalance, sumBalance, isLedgerNonNegative };
