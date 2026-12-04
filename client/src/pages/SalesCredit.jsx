import { useState, useEffect, useCallback } from 'react';
import api from '../api/axios';
import { ArrowLeft, Plus, Search, Wallet } from 'lucide-react';
import Notification from '../components/Notification';
import InlineLoader from '../components/InlineLoader';
import ProductPicker from '../components/ProductPicker';
import Pagination from '../components/Pagination';
import { formatRupees, PAYMENT_MODES } from '../utils/constants';
import { balanceTextClass, formatBalance } from '../utils/balance';
import { formatShortDate } from '../utils/dateUtils';

const PAGE_SIZE = 25;
const SEARCH_DEBOUNCE_MS = 300;
const EMPTY_FORM = { amount: '', payment_mode: 'CASH', note: '', products: [] };

const TYPE_LABELS = { OPENING: 'Opening balance', CREDIT_GIVEN: 'Credit given', PAYMENT: 'Payment received', REVERSAL: 'Reversal' };

const toPayloadProducts = (items) => items.map(({ id, quantity }) => (
    quantity === '' ? { product_id: id } : { product_id: id, quantity: Number(quantity) }
));

// Salesperson view of customer credit: find a customer, read the ledger, record a payment collected or a
// credit given. There is no edit, delete or add-customer here — the server does not offer them either;
// an admin corrects mistakes. Entries are always dated today by the server.
const SalesCredit = () => {
    const [search, setSearch] = useState('');
    const [customers, setCustomers] = useState([]);
    const [listLoading, setListLoading] = useState(true);
    const [selected, setSelected] = useState(null); // { id, name }
    const [notification, setNotification] = useState(null);

    const [ledger, setLedger] = useState(null);
    const [ledgerPage, setLedgerPage] = useState(1);
    const [ledgerLoading, setLedgerLoading] = useState(false);

    const [products, setProducts] = useState([]);
    const [entryType, setEntryType] = useState(null); // 'PAYMENT' | 'CREDIT_GIVEN' | null
    const [form, setForm] = useState(EMPTY_FORM);
    const [submitting, setSubmitting] = useState(false);

    const fetchCustomers = useCallback(async (term) => {
        try {
            const res = await api.get('/api/sales-credit/customers', { params: { search: term || undefined, limit: 50 } });
            setCustomers(res.data.customers || []);
        } catch (err) {
            setNotification({ type: 'error', message: err.response?.data?.message || 'Failed to load customers. Please refresh.' });
        } finally {
            setListLoading(false);
        }
    }, []);

    useEffect(() => {
        const timer = setTimeout(() => fetchCustomers(search.trim()), SEARCH_DEBOUNCE_MS);
        return () => clearTimeout(timer);
    }, [search, fetchCustomers]);

    const fetchLedger = useCallback(async () => {
        if (!selected) return;
        setLedgerLoading(true);
        try {
            const res = await api.get(`/api/sales-credit/customers/${selected.id}/ledger`, { params: { page: ledgerPage, limit: PAGE_SIZE } });
            setLedger(res.data);
        } catch (err) {
            setNotification({ type: 'error', message: err.response?.data?.message || 'Failed to load ledger. Please refresh.' });
        } finally {
            setLedgerLoading(false);
        }
    }, [selected, ledgerPage]);

    useEffect(() => { fetchLedger(); }, [fetchLedger]);

    useEffect(() => {
        api.get('/api/products')
            .then(res => setProducts(res.data))
            .catch(() => setProducts([])); // products are optional on a credit
    }, []);

    const openCustomer = (c) => { setSelected(c); setLedger(null); setLedgerPage(1); };
    const closeCustomer = () => { setSelected(null); setLedger(null); setEntryType(null); fetchCustomers(search.trim()); };

    const openEntry = (type) => { setForm(EMPTY_FORM); setEntryType(type); };
    const closeEntry = () => { setEntryType(null); setForm(EMPTY_FORM); };

    const balance = ledger?.balance ?? 0;
    const owed = Math.max(balance, 0);
    // Anything typed above what is owed is kept as an advance: shown to the salesperson and sent as allow_excess.
    const typedAmount = Number(form.amount) || 0;
    const excess = entryType === 'PAYMENT' ? Math.max(Number((typedAmount - owed).toFixed(2)), 0) : 0;

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (submitting) return;
        setSubmitting(true);
        try {
            const payload = { type: entryType, amount: Number(form.amount) };
            if (form.note.trim()) payload.note = form.note.trim();
            if (entryType === 'PAYMENT') {
                payload.payment_mode = form.payment_mode;
                if (excess > 0) payload.allow_excess = true;
            }
            else if (form.products.length > 0) payload.products = toPayloadProducts(form.products);

            await api.post(`/api/sales-credit/customers/${selected.id}/entries`, payload);
            setNotification({ type: 'success', message: entryType === 'PAYMENT' ? 'Payment recorded' : 'Credit recorded' });
            closeEntry();
            setLedgerPage(1);
            fetchLedger();
        } catch (err) {
            setNotification({ type: 'error', message: err.response?.data?.message || 'Failed to save entry. Please try again.' });
        } finally {
            setSubmitting(false);
        }
    };

    const pickerProducts = products.map(p => ({ id: p.id, name: p.name, unit: p.unit }));

    return (
        <div className="space-y-4">
            <div>
                <h1 className="text-2xl md:text-3xl font-bold text-gray-900">Customer Credit</h1>
                <p className="text-sm text-gray-500 mt-1">Record payments you collect and credit you give. Entries cannot be changed once saved — ask an admin to correct a mistake.</p>
            </div>

            {!selected && (
                <>
                    <div className="relative">
                        <Search className="w-5 h-5 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" aria-hidden="true" />
                        <input
                            type="search" value={search} onChange={e => setSearch(e.target.value)}
                            placeholder="Search customer by name" aria-label="Search customers"
                            className="w-full pl-10 pr-3 py-2.5 border border-gray-300 rounded-lg shadow-sm"
                        />
                    </div>
                    <div className="bg-white rounded-xl shadow-sm border border-gray-200 divide-y divide-gray-100">
                        {listLoading && <InlineLoader message="Loading customers…" />}
                        {!listLoading && customers.length === 0 && (
                            <p className="px-6 py-8 text-center text-gray-500">{search.trim() ? 'No customers match your search' : 'No customers yet'}</p>
                        )}
                        {customers.map(c => (
                            <button key={c.id} type="button" onClick={() => openCustomer(c)}
                                className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-gray-50">
                                <span className="min-w-0">
                                    <span className="block font-medium text-gray-900 truncate">{c.name}</span>
                                    {c.mobile && <span className="block text-xs text-gray-500">{c.mobile}</span>}
                                </span>
                                <span className={`text-sm font-semibold whitespace-nowrap ${balanceTextClass(c.balance)}`}>{formatBalance(c.balance)}</span>
                            </button>
                        ))}
                    </div>
                </>
            )}

            {selected && (
                <div className="space-y-4">
                    <button type="button" onClick={closeCustomer} className="inline-flex items-center text-sm text-blue-700 hover:text-blue-900">
                        <ArrowLeft className="w-4 h-4 mr-1" /> All customers
                    </button>

                    <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 md:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                        <div>
                            <h2 className="text-xl font-bold text-gray-900">{selected.name}</h2>
                            {selected.mobile && (
                                <p className="text-sm text-gray-600 mt-0.5">
                                    <a href={`tel:${selected.mobile.replace(/[^\d+]/g, '')}`} className="text-blue-700 hover:underline">{selected.mobile}</a>
                                </p>
                            )}
                            <p className="text-sm text-gray-500 mt-1 flex items-center gap-1">
                                <Wallet className="w-4 h-4" aria-hidden="true" /> {balance < 0 ? 'Advance held' : 'Balance owed'}
                            </p>
                            <p className={`text-2xl font-bold ${balanceTextClass(balance)}`} data-testid="balance">{formatBalance(balance)}</p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <button type="button" onClick={() => openEntry('PAYMENT')} disabled={!ledger}
                                className="inline-flex items-center px-4 py-2 bg-green-600 text-white rounded-md hover:bg-green-700 disabled:opacity-50">
                                <Plus className="w-5 h-5 mr-2" /> Record Payment
                            </button>
                            <button type="button" onClick={() => openEntry('CREDIT_GIVEN')} disabled={!ledger}
                                className="inline-flex items-center px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50">
                                <Plus className="w-5 h-5 mr-2" /> Add Credit
                            </button>
                        </div>
                    </div>

                    <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-x-auto">
                        <table className="min-w-full divide-y divide-gray-200">
                            <thead className="bg-blue-50 border-b border-blue-100">
                                <tr>
                                    {['Date', 'Type', 'Products', 'Note', 'Added By'].map(h => (
                                        <th key={h} className="px-4 py-3 text-left text-sm font-bold text-blue-800 uppercase tracking-wide">{h}</th>
                                    ))}
                                    <th className="px-4 py-3 text-right text-sm font-bold text-blue-800 uppercase tracking-wide">Amount</th>
                                    <th className="px-4 py-3 text-right text-sm font-bold text-blue-800 uppercase tracking-wide">Balance</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-200">
                                {ledgerLoading && !ledger && <tr><td colSpan="7"><InlineLoader message="Loading ledger…" /></td></tr>}
                                {ledger && ledger.entries.length === 0 && (
                                    <tr><td colSpan="7" className="px-6 py-8 text-center text-gray-500">No entries yet</td></tr>
                                )}
                                {ledger?.entries.map(e => (
                                    <tr key={e.id} className={e.is_reversed || e.type === 'REVERSAL' ? 'bg-gray-50 text-gray-400' : ''}>
                                        <td className="px-4 py-3 text-sm whitespace-nowrap">{formatShortDate(e.entry_date)}</td>
                                        <td className="px-4 py-3 text-sm whitespace-nowrap">
                                            {TYPE_LABELS[e.type]}
                                            {e.payment_mode && <span className="ml-1 text-xs text-gray-500">({e.payment_mode})</span>}
                                        </td>
                                        <td className="px-4 py-3 text-sm">
                                            {e.products?.length > 0 ? e.products.map(p => (
                                                <span key={p.id} className="mr-1 px-2 py-0.5 text-xs font-medium rounded-full bg-blue-100 text-blue-800 whitespace-nowrap">
                                                    {p.name}{p.quantity != null && ` × ${p.quantity}${p.unit ? ` ${p.unit}` : ''}`}
                                                </span>
                                            )) : '—'}
                                        </td>
                                        <td className="px-4 py-3 text-sm whitespace-pre-wrap break-words max-w-xs">{e.note || '—'}</td>
                                        <td className="px-4 py-3 text-sm whitespace-nowrap">{e.created_by_name || '—'}</td>
                                        <td className={`px-4 py-3 text-sm text-right font-medium whitespace-nowrap ${e.signed_amount > 0 ? 'text-red-600' : 'text-green-600'}`}>
                                            {e.signed_amount > 0 ? '+' : '−'}{formatRupees(e.amount)}
                                        </td>
                                        <td className="px-4 py-3 text-sm text-right font-semibold whitespace-nowrap">{formatBalance(e.running_balance)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <Pagination pagination={ledger?.pagination} onPageChange={setLedgerPage} noun="entries" />
                </div>
            )}

            {entryType && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
                    <div className="bg-white rounded-lg p-6 md:p-8 max-w-md w-full max-h-[90vh] overflow-y-auto">
                        <h3 className="text-lg font-bold mb-1">{entryType === 'PAYMENT' ? 'Record Payment' : 'Add Credit'}</h3>
                        <p className="text-sm text-gray-500 mb-4">
                            {selected.name}
                            {entryType === 'PAYMENT' && ` — ${balance < 0 ? `advance held ${formatRupees(-balance)}` : owed > 0 ? `owes ${formatRupees(owed)}` : 'owes nothing'}`}
                        </p>
                        <form onSubmit={handleSubmit} className="space-y-4">
                            <div>
                                <label className="block text-sm font-medium text-gray-700">Amount (₹)</label>
                                <input
                                    type="number" inputMode="decimal" min="0.01" step="0.01"
                                    value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2" required autoFocus
                                />
                                {entryType === 'PAYMENT' && owed > 0 && (
                                    <button type="button" onClick={() => setForm({ ...form, amount: String(owed) })}
                                        className="mt-2 px-3 py-1.5 text-sm font-semibold rounded-md border border-green-600 text-green-700 hover:bg-green-50">
                                        Full amount {formatRupees(owed)}
                                    </button>
                                )}
                            </div>
                            {excess > 0 && (
                                <p className="p-3 rounded-md border border-purple-200 bg-purple-50 text-sm font-medium text-purple-900" aria-live="polite">
                                    {owed > 0
                                        ? `${formatRupees(excess)} is more than the ${formatRupees(owed)} owed. The extra ${formatRupees(excess)} will be saved as advance.`
                                        : `Nothing is owed. The whole ${formatRupees(excess)} will be saved as advance.`}
                                </p>
                            )}
                            {entryType === 'PAYMENT' ? (
                                <div>
                                    <label className="block text-sm font-medium text-gray-700">Payment mode</label>
                                    <select value={form.payment_mode} onChange={e => setForm({ ...form, payment_mode: e.target.value })}
                                        className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2">
                                        {PAYMENT_MODES.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                                    </select>
                                </div>
                            ) : (
                                <ProductPicker products={pickerProducts} value={form.products} onChange={items => setForm({ ...form, products: items })} />
                            )}
                            <div>
                                <label className="block text-sm font-medium text-gray-700">Note (optional)</label>
                                <textarea rows={3} maxLength={2000} value={form.note} onChange={e => setForm({ ...form, note: e.target.value })}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2 resize-y" />
                            </div>
                            <p className="text-xs text-gray-500">Saved with today&apos;s date. It cannot be edited or deleted afterwards.</p>
                            <div className="flex justify-end space-x-3">
                                <button type="button" onClick={closeEntry} className="px-4 py-2 border border-gray-300 rounded-md text-gray-700 hover:bg-gray-50">Cancel</button>
                                <button type="submit" disabled={submitting} className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50">Save</button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {notification && (
                <Notification type={notification.type} message={notification.message} onClose={() => setNotification(null)} />
            )}
        </div>
    );
};

export default SalesCredit;
