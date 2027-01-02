/**
 * Rules and names shared by the admin and salesperson credit ledgers, and the customer statement.
 */
import { getIndiaDate } from './dateUtils';

export const ENTRY_TYPE_LABELS = { OPENING: 'Opening balance', CREDIT_GIVEN: 'Credit given', PAYMENT: 'Payment received', REVERSAL: 'Reversal' };

/** Picker rows -> API items; a blank quantity is simply left out (the quantity is optional). */
export const toPayloadProducts = (items) => items.map(({ id, quantity }) => (
    quantity === '' ? { product_id: id } : { product_id: id, quantity: Number(quantity) }
));

export const emptyEntryForm = () => ({ amount: '', entry_date: getIndiaDate(), payment_mode: 'CASH', note: '', products: [] });

export const formFromEntry = (entry) => ({
    amount: String(entry.amount),
    entry_date: entry.entry_date,
    payment_mode: entry.payment_mode || 'CASH',
    note: entry.note || '',
    products: (entry.products || []).map(p => ({ id: p.id, quantity: p.quantity == null ? '' : String(p.quantity) })),
});

/** What can be collected before it becomes an advance: the balance owed, plus the payment's own amount while editing it. */
export const amountOwed = (balance, editing) => Math.max(0, editing ? Number((balance + editing.amount).toFixed(2)) : balance);

/** How much of a typed payment is more than is owed. An edit that leaves the amount alone adds no new excess. */
export const excessAmount = (typed, owed, editing) => {
    const amount = Number(typed);
    if (!(amount > 0) || amount === editing?.amount) return 0;
    return Math.max(Number((amount - owed).toFixed(2)), 0);
};

/** The products on sale, plus any already on the edited entry even if switched off since. */
export const pickableProducts = (products, editing) =>
    [...products, ...(editing?.products || []).filter(p => !products.some(x => x.id === p.id))];
