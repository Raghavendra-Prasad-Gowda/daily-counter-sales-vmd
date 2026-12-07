import { useState, useEffect, useCallback, useRef } from 'react';
import api from '../api/axios';
import { Plus, Wallet, Pencil, Trash2 } from 'lucide-react';
import Notification from './Notification';
import InlineLoader from './InlineLoader';
import ConfirmationModal from './ConfirmationModal';
import ProductPicker from './ProductPicker';
import LedgerFilters from './LedgerFilters';
import { EMPTY_FILTERS, filtersToParams, countActiveFilters } from '../utils/ledgerFilters';
import { formatRupees, PAYMENT_MODES } from '../utils/constants';
import { balanceTextClass, formatBalance } from '../utils/balance';
import { getIndiaDate, formatShortDate } from '../utils/dateUtils';
import { fetchAllPages } from '../utils/fetchAllPages';

const LEDGER_FETCH_SIZE = 100; // the server's largest page; the whole ledger is read in pages of this size and shown in one scrolling table
const FILTER_DEBOUNCE_MS = 300;

// Names used in the edit form's title ("Edit Credit") — the table column uses TYPE_LABELS below.
// Picker rows -> API items; a blank quantity is simply left out (the quantity is optional).
const toPayloadProducts = (items) => items.map(({ id, quantity }) => (
    quantity === '' ? { product_id: id } : { product_id: id, quantity: Number(quantity) }
));

const EDIT_LABELS = {
    OPENING: 'Opening Balance',
    CREDIT_GIVEN: 'Credit',
    PAYMENT: 'Payment',
};

const TYPE_LABELS = {
    OPENING: 'Opening balance',
    CREDIT_GIVEN: 'Credit given',
    PAYMENT: 'Payment received',
    REVERSAL: 'Reversal',
};

// The full ledger of one customer: balance, Record Payment / Add Credit, filters and history.
// Used on its own page (/customers/:id) and inside the split view on /customers.
// `onChanged` runs after a successful add / edit / delete so a list showing the balance can refresh.
const CustomerLedgerPanel = ({ customerId: id, onChanged }) => {
    const [customer, setCustomer] = useState(null);
    const [balance, setBalance] = useState(0);
    const [entries, setEntries] = useState([]);
    const [entriesTotal, setEntriesTotal] = useState(0);
    const [filterOptions, setFilterOptions] = useState({ users: [], products: [] });
    const [filters, setFilters] = useState(EMPTY_FILTERS);
    const [appliedFilters, setAppliedFilters] = useState(EMPTY_FILTERS);
    const [loading, setLoading] = useState(true);
    const [entryType, setEntryType] = useState(null); // 'CREDIT_GIVEN' | 'PAYMENT' | 'OPENING' (editing only) | null
    const [editing, setEditing] = useState(null); // the entry being edited, or null when adding
    const [form, setForm] = useState({ amount: '', entry_date: '', payment_mode: 'CASH', note: '', products: [] });
    const [products, setProducts] = useState([]);
    const [notification, setNotification] = useState(null);
    const [confirmation, setConfirmation] = useState({ isOpen: false });
    const [submitting, setSubmitting] = useState(false);

    // No pages: every entry (newest first) is read 100 at a time into one scrolling table. Only the newest request
    // may update the screen, so a slow older answer cannot overwrite a newer one (e.g. after typing a filter).
    const latestFetch = useRef(0);
    const fetchLedger = useCallback(async () => {
        const mine = ++latestFetch.current;
        try {
            const { first, rows } = await fetchAllPages(
                (page) => api.get(`/api/customers/${id}/ledger`, { params: { page, limit: LEDGER_FETCH_SIZE, ...filtersToParams(appliedFilters) } }),
                (data) => data.entries,
            );
            if (mine !== latestFetch.current) return;
            setCustomer(first.customer);
            setBalance(first.balance);
            setEntries(rows);
            setEntriesTotal(first.entries_total ?? rows.length);
            if (first.filter_options) setFilterOptions(first.filter_options);
        } catch (err) {
            if (mine !== latestFetch.current) return;
            setNotification({ type: 'error', message: err.response?.data?.message || 'Failed to load ledger. Please refresh.' });
        } finally {
            if (mine === latestFetch.current) setLoading(false);
        }
    }, [id, appliedFilters]);

    useEffect(() => {
        fetchLedger();
    }, [fetchLedger]);

    // Filters run on the server (they must cover every entry); wait for typing to settle, then reload.
    useEffect(() => {
        const timer = setTimeout(() => setAppliedFilters(filters), FILTER_DEBOUNCE_MS);
        return () => clearTimeout(timer);
    }, [filters]);

    // Products enabled in the daily sales counter (active only)
    useEffect(() => {
        api.get('/api/products')
            .then(res => setProducts(Array.isArray(res.data) ? res.data : []))
            .catch(() => setProducts([]));
    }, []);

    const openEntryModal = (type) => {
        setEditing(null);
        setForm({ amount: '', entry_date: getIndiaDate(), payment_mode: 'CASH', note: '', products: [] });
        setEntryType(type);
    };

    const openEditModal = (entry) => {
        setEditing(entry);
        setForm({
            amount: String(entry.amount),
            entry_date: entry.entry_date,
            payment_mode: entry.payment_mode || 'CASH',
            note: entry.note || '',
            products: (entry.products || []).map(p => ({ id: p.id, quantity: p.quantity == null ? '' : String(p.quantity) })),
        });
        setEntryType(entry.type);
    };

    const closeEntryModal = () => {
        setEntryType(null);
        setEditing(null);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setSubmitting(true);
        try {
            if (editing) {
                const changes = {
                    amount: Number(form.amount),
                    entry_date: form.entry_date,
                    note: form.note, // an empty note clears it
                };
                if (editing.type === 'PAYMENT') {
                    changes.payment_mode = form.payment_mode;
                    if (excess > 0) changes.allow_excess = true; // the extra is kept as an advance automatically
                } else changes.products = toPayloadProducts(form.products); // an empty list clears the products
                await api.put(`/api/customers/${id}/entries/${editing.id}`, changes);
                closeEntryModal();
                onChanged?.();
                setNotification({ type: 'success', message: `${EDIT_LABELS[editing.type]} updated` });
                fetchLedger();
                return;
            }
            const payload = {
                type: entryType,
                amount: Number(form.amount),
                entry_date: form.entry_date,
                note: form.note || undefined,
            };
            if (entryType === 'PAYMENT') {
                payload.payment_mode = form.payment_mode;
                if (excess > 0) payload.allow_excess = true;
            }
            if (entryType === 'CREDIT_GIVEN' && form.products.length > 0) payload.products = toPayloadProducts(form.products);
            await api.post(`/api/customers/${id}/entries`, payload);
            closeEntryModal();
            onChanged?.();
            setNotification({ type: 'success', message: entryType === 'PAYMENT' ? 'Payment recorded' : 'Credit recorded' });
            fetchLedger();
        } catch (err) {
            setNotification({ type: 'error', message: err.response?.data?.message || 'Failed to save entry. Please try again.' });
        } finally {
            setSubmitting(false);
        }
    };

    const deleteEntry = async (entry) => {
        setSubmitting(true);
        try {
            await api.delete(`/api/customers/${id}/entries/${entry.id}`);
            onChanged?.();
            setNotification({ type: 'success', message: 'Entry deleted' });
            fetchLedger();
        } catch (err) {
            setNotification({ type: 'error', message: err.response?.data?.message || 'Failed to delete entry.' });
        } finally {
            setSubmitting(false);
        }
    };

    const handleDeleteClick = (entry) => {
        const goesUp = entry.type === 'PAYMENT'; // a payment lowered what was owed; the others raised it
        setConfirmation({
            isOpen: true,
            title: 'Delete Entry',
            message: `Delete this ${TYPE_LABELS[entry.type].toLowerCase()} of ${formatRupees(entry.amount)}? The balance owed will go ${goesUp ? 'up' : 'down'} by ${formatRupees(entry.amount)}. This cannot be undone, but it is recorded in the audit log.`,
            action: () => deleteEntry(entry),
            isDanger: true
        });
    };

    // Products already on the entry are always selectable, even if the product has been switched off since.
    // The most a payment can be: everything owed (plus the payment's own amount while editing it).
    // (Never below 0: a customer holding an advance owes nothing, so every rupee collected is excess.)
    const fullPayment = entryType === 'PAYMENT' ? Math.max(0, editing ? Number((balance + editing.amount).toFixed(2)) : balance) : undefined;
    // Anything above that is excess: it is saved as an advance automatically (the form just says so).
    const amountTyped = Number(form.amount);
    // (Editing a payment without touching its amount adds no new excess, so nothing is announced or sent.)
    const amountUnchanged = Boolean(editing) && amountTyped === editing.amount;
    const excess = entryType === 'PAYMENT' && amountTyped > 0 && !amountUnchanged ? Number((amountTyped - fullPayment).toFixed(2)) : 0;
    const pickerProducts = [...products, ...(editing?.products || []).filter(p => !products.some(x => x.id === p.id))];

    const canAdd = customer?.is_active;
    const history = entries; // the server returns newest first

    return (
        <div className="space-y-6">
            {submitting && (
                <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-sm">
                    <div className="bg-white rounded-2xl shadow-2xl px-10 py-8 flex flex-col items-center gap-4">
                        <span className="text-5xl animate-bounce">🥛</span>
                        <p className="text-blue-700 font-semibold text-base">Processing…</p>
                    </div>
                </div>
            )}

            <div className="bg-slate-50/80 rounded-xl shadow-sm border border-slate-200 p-4 md:p-6 flex flex-col sm:flex-row gap-4 sm:justify-between sm:items-center">
                <div>
                    <h2 className="text-xl sm:text-2xl md:text-3xl font-extrabold text-gray-900 tracking-tight break-words">
                        {customer?.name || 'Customer'}
                        {customer && !customer.is_active && <span className="ml-3 px-2 text-xs font-semibold rounded-full bg-red-100 text-red-800 align-middle">Deleted</span>}
                    </h2>
                    {customer?.mobile && <p className="text-sm text-gray-500 mt-1">{customer.mobile}</p>}
                </div>
                <div className="sm:text-right">
                    <p className="text-sm font-medium text-gray-500">{balance < 0 ? 'Advance held' : 'Balance owed'}</p>
                    <p className={`text-2xl sm:text-3xl font-extrabold break-words ${balanceTextClass(balance)}`}>{formatRupees(Math.abs(balance))}</p>
                </div>
            </div>

            {canAdd && (
                <div className="flex flex-col sm:flex-row gap-3">
                    <button onClick={() => openEntryModal('PAYMENT')}
                        className="flex items-center justify-center whitespace-nowrap px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700">
                        <Wallet className="w-5 h-5 mr-2" /> Record Payment
                    </button>
                    <button onClick={() => openEntryModal('CREDIT_GIVEN')}
                        className="flex items-center justify-center whitespace-nowrap px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700">
                        <Plus className="w-5 h-5 mr-2" /> Add Credit
                    </button>
                </div>
            )}

            <LedgerFilters filters={filters} onChange={setFilters} options={filterOptions}
                matching={entries.length} total={entriesTotal} />

            <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-auto overscroll-contain max-h-[70vh]" aria-label="Ledger entries" tabIndex={0}>
                <table className="min-w-full divide-y divide-gray-200">
                    <thead className="bg-blue-50 border-b border-blue-100 sticky top-0 z-10">
                        <tr>
                            <th className="px-1.5 xl:px-4 py-3 text-left text-xs xl:text-sm font-bold text-blue-800 uppercase tracking-wide">Date</th>
                            <th className="px-1.5 xl:px-4 py-3 text-left text-xs xl:text-sm font-bold text-blue-800 uppercase tracking-wide">Type</th>
                            <th className="px-1.5 xl:px-4 py-3 text-left text-xs xl:text-sm font-bold text-blue-800 uppercase tracking-wide">Products</th>
                            <th className="px-1.5 xl:px-4 py-3 text-left text-xs xl:text-sm font-bold text-blue-800 uppercase tracking-wide">Note</th>
                            <th className="px-1.5 xl:px-4 py-3 text-left text-xs xl:text-sm font-bold text-blue-800 uppercase tracking-wide">Added By</th>
                            <th className="px-1.5 xl:px-4 py-3 text-right text-xs xl:text-sm font-bold text-blue-800 uppercase tracking-wide">Amount</th>
                            <th className="px-1.5 xl:px-4 py-3 text-right text-xs xl:text-sm font-bold text-blue-800 uppercase tracking-wide">Balance</th>
                            <th className="px-1.5 xl:px-4 py-3 text-center text-xs xl:text-sm font-bold text-blue-800 uppercase tracking-wide">Action</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                        {loading && history.length === 0 && (
                            <tr><td colSpan="8"><InlineLoader message="Loading ledger…" /></td></tr>
                        )}
                        {!loading && history.length === 0 && (
                            <tr><td colSpan="8" className="px-6 py-8 text-center text-gray-500">{countActiveFilters(appliedFilters) > 0 ? 'No entries match these filters' : 'No entries yet'}</td></tr>
                        )}
                        {history.map((e) => (
                            <tr key={e.id} className={e.is_reversed || e.type === 'REVERSAL' ? 'bg-gray-50 text-gray-400' : 'hover:bg-gray-50'}>
                                <td className="px-1.5 xl:px-4 py-3 text-xs xl:text-sm whitespace-nowrap">{formatShortDate(e.entry_date)}</td>
                                <td className="px-1.5 xl:px-4 py-3 text-xs xl:text-sm xl:whitespace-nowrap">
                                    {TYPE_LABELS[e.type]}
                                    {e.payment_mode && <span className="ml-1 text-xs text-gray-500">({e.payment_mode})</span>}
                                    {e.is_reversed && <span className="ml-2 text-xs font-semibold text-amber-600">Reversed</span>}
                                </td>
                                <td className="px-1.5 xl:px-4 py-3 text-xs xl:text-sm">
                                    {e.products?.length > 0 ? (
                                        <div className="flex flex-col items-start gap-1 min-w-[5rem] xl:min-w-[8rem]">
                                            {e.products.map(p => (
                                                <span key={p.id} className="px-2 py-0.5 text-xs font-medium rounded-full bg-blue-100 text-blue-800 whitespace-nowrap">
                                                    {p.name}{p.quantity != null && <span className="font-semibold"> × {p.quantity}{p.unit ? ` ${p.unit}` : ''}</span>}
                                                </span>
                                            ))}
                                        </div>
                                    ) : '—'}
                                </td>
                                <td className="px-1.5 xl:px-4 py-3 text-xs xl:text-sm whitespace-pre-wrap break-words max-w-[10rem] xl:max-w-xs">{e.note || '—'}</td>
                                <td className="px-1.5 xl:px-4 py-3 text-xs xl:text-sm xl:whitespace-nowrap">
                                    {e.created_by_name ? (
                                        <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-purple-100 text-purple-800">{e.created_by_name}</span>
                                    ) : '—'}
                                </td>
                                <td className={`px-1.5 xl:px-4 py-3 text-xs xl:text-sm text-right font-medium whitespace-nowrap ${e.signed_amount > 0 ? 'text-red-600' : 'text-green-600'}`}>
                                    {e.signed_amount > 0 ? '+' : '−'}{formatRupees(e.amount)}
                                </td>
                                <td className={`px-1.5 xl:px-4 py-3 text-xs xl:text-sm text-right font-semibold whitespace-nowrap ${e.running_balance < 0 ? 'text-purple-600' : ''}`}>{formatBalance(e.running_balance)}</td>
                                <td className="px-1.5 xl:px-4 py-3 text-center">
                                    {canAdd && !e.is_reversed && e.type !== 'REVERSAL' && (
                                        <div className="flex items-center justify-center gap-3">
                                            <button onClick={() => openEditModal(e)} className="text-blue-600 hover:text-blue-800" title="Edit entry" aria-label="Edit entry">
                                                <Pencil className="w-4 h-4" />
                                            </button>
                                            <button onClick={() => handleDeleteClick(e)} className="text-red-600 hover:text-red-800" title="Delete entry" aria-label="Delete entry">
                                                <Trash2 className="w-4 h-4" />
                                            </button>
                                        </div>
                                    )}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            {entryType && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
                    <div className="bg-white rounded-lg p-6 md:p-8 max-w-md w-full">
                        <h3 className="text-lg font-bold mb-1">{editing ? `Edit ${EDIT_LABELS[editing.type]}` : (entryType === 'PAYMENT' ? 'Record Payment' : 'Add Credit')}</h3>
                        {entryType === 'PAYMENT' && (
                            <p className="text-sm text-gray-500 mb-4">
                                {balance > 0 ? `Currently owed: ${formatRupees(balance)}`
                                    : balance < 0 ? `Advance held: ${formatRupees(-balance)}`
                                        : 'Nothing is owed. Anything collected is kept as an advance.'}
                            </p>
                        )}
                        <form onSubmit={handleSubmit} className="space-y-4">
                            <div>
                                <label className="block text-sm font-medium text-gray-700">Amount (₹)</label>
                                <input
                                    type="number" min="0.01" step="0.01"
                                    value={form.amount}
                                    onChange={e => setForm({ ...form, amount: e.target.value })}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2"
                                    required autoFocus
                                />
                                {entryType === 'PAYMENT' && fullPayment > 0 && (
                                    <div className="mt-2 flex flex-wrap gap-2">
                                        {[0.5, 0.75].map(share => (
                                            <button key={share} type="button" onClick={() => setForm({ ...form, amount: String(Number((fullPayment * share).toFixed(2))) })}
                                                className="px-3 py-1.5 text-sm font-semibold rounded-md border border-gray-300 text-gray-700 hover:bg-gray-50">
                                                {share * 100}%
                                            </button>
                                        ))}
                                        <button type="button" onClick={() => setForm({ ...form, amount: String(fullPayment) })}
                                            className="px-3 py-1.5 text-sm font-semibold rounded-md border border-green-600 text-green-700 hover:bg-green-50">
                                            Full amount {formatRupees(fullPayment)}
                                        </button>
                                    </div>
                                )}
                                {excess > 0 && (
                                    <p className="mt-3 p-3 rounded-md border border-purple-200 bg-purple-50 text-sm font-medium text-purple-900" aria-live="polite">
                                        {fullPayment > 0
                                            ? `${formatRupees(excess)} is more than the ${formatRupees(fullPayment)} owed. The extra ${formatRupees(excess)} will be saved as advance.`
                                            : `Nothing is owed. The whole ${formatRupees(excess)} will be saved as advance.`}
                                    </p>
                                )}
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-700">Date</label>
                                <input
                                    type="date" max={getIndiaDate()}
                                    value={form.entry_date}
                                    onChange={e => setForm({ ...form, entry_date: e.target.value })}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2"
                                    required
                                />
                            </div>
                            {entryType === 'PAYMENT' && (
                                <div>
                                    <label className="block text-sm font-medium text-gray-700">Payment mode</label>
                                    <select
                                        value={form.payment_mode}
                                        onChange={e => setForm({ ...form, payment_mode: e.target.value })}
                                        className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2"
                                    >
                                        {PAYMENT_MODES.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                                    </select>
                                </div>
                            )}
                            {entryType !== 'PAYMENT' && (
                                <ProductPicker products={pickerProducts} value={form.products}
                                    onChange={items => setForm({ ...form, products: items })} />
                            )}
                            <div>
                                <label className="block text-sm font-medium text-gray-700">Note (optional)</label>
                                <textarea
                                    rows={5} maxLength={2000}
                                    value={form.note}
                                    onChange={e => setForm({ ...form, note: e.target.value })}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2 resize-y"
                                />
                            </div>
                            <div className="flex justify-end space-x-3 mt-6">
                                <button type="button" onClick={closeEntryModal} className="px-4 py-2 border border-gray-300 rounded-md text-gray-700 hover:bg-gray-50">
                                    Cancel
                                </button>
                                <button type="submit" disabled={submitting} className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50">
                                    Save
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {notification && (
                <Notification type={notification.type} message={notification.message} onClose={() => setNotification(null)} />
            )}

            <ConfirmationModal
                isOpen={confirmation.isOpen}
                onClose={() => setConfirmation({ ...confirmation, isOpen: false })}
                onConfirm={confirmation.action}
                title={confirmation.title}
                message={confirmation.message}
                isDanger={confirmation.isDanger}
                confirmText="Delete"
            />
        </div>
    );
};

export default CustomerLedgerPanel;
