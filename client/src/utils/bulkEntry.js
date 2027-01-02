/** The figures and payload of a bulk credit / recovery save. Money is added up in paise. */
export const paise = (rupees) => Math.round((Number(rupees) || 0) * 100);

export const cleanAmount = (text) => text.replace(/[^0-9.]/g, '').replace(/^(\d*\.?\d{0,2}).*$/, '$1');

const RECOVERY_MODE = 'CASH'; // bulk recovery does not ask how it was paid; the server requires a mode

/** Per row: what is owed before and after, and how much of a recovery is more than owed (kept as advance). */
export const viewRows = (rows, recovery) => rows.map(r => {
    const balance = r.customer.balance || 0;
    const amount = paise(r.amount) / 100;
    const after = (paise(balance) + (recovery ? -1 : 1) * paise(amount)) / 100;
    const excess = recovery ? Math.max(paise(amount) - Math.max(paise(balance), 0), 0) / 100 : 0;
    return { ...r, id: r.customer.id, balance, value: amount, after, excess };
});

export const toBulkEntry = (row, recovery) => {
    const entry = { customer_id: row.id, amount: row.value };
    if (row.note.trim()) entry.note = row.note.trim();
    if (recovery) {
        entry.payment_mode = RECOVERY_MODE;
        if (row.excess > 0) entry.allow_excess = true;
    } else if (row.items.length > 0) {
        entry.products = row.items.map(({ id, quantity }) => (
            Number(quantity) > 0 ? { product_id: id, quantity: Number(quantity) } : { product_id: id }
        ));
    }
    return entry;
};
