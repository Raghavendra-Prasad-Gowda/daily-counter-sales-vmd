import { useState, useEffect, useCallback } from 'react';
import { Link, useParams } from 'react-router-dom';
import api from '../api/axios';
import { ArrowLeft, Plus, Wallet, Undo2 } from 'lucide-react';
import Notification from '../components/Notification';
import ConfirmationModal from '../components/ConfirmationModal';
import { formatRupees, PAYMENT_MODES } from '../utils/constants';
import { getIndiaDate, formatShortDate } from '../utils/dateUtils';

const TYPE_LABELS = {
    OPENING: 'Opening balance',
    CREDIT_GIVEN: 'Credit given',
    PAYMENT: 'Payment received',
    REVERSAL: 'Reversal',
};

const CustomerLedger = () => {
    const { id } = useParams();
    const [customer, setCustomer] = useState(null);
    const [balance, setBalance] = useState(0);
    const [entries, setEntries] = useState([]);
    const [loading, setLoading] = useState(true);
    const [entryType, setEntryType] = useState(null); // 'CREDIT_GIVEN' | 'PAYMENT' | null
    const [form, setForm] = useState({ amount: '', entry_date: '', payment_mode: 'CASH', note: '', product_id: '' });
    const [products, setProducts] = useState([]);
    const [productQuery, setProductQuery] = useState('');
    const [productOpen, setProductOpen] = useState(false);
    const [notification, setNotification] = useState(null);
    const [confirmation, setConfirmation] = useState({ isOpen: false });
    const [submitting, setSubmitting] = useState(false);

    const fetchLedger = useCallback(async () => {
        try {
            const res = await api.get(`/api/customers/${id}/ledger`);
            setCustomer(res.data.customer);
            setBalance(res.data.balance);
            setEntries(res.data.entries);
        } catch (err) {
            setNotification({ type: 'error', message: err.response?.data?.message || 'Failed to load ledger. Please refresh.' });
        } finally {
            setLoading(false);
        }
    }, [id]);

    useEffect(() => {
        fetchLedger();
    }, [fetchLedger]);

    // Products enabled in the daily sales counter (active only)
    useEffect(() => {
        api.get('/api/products')
            .then(res => setProducts(Array.isArray(res.data) ? res.data : []))
            .catch(() => setProducts([]));
    }, []);

    const openEntryModal = (type) => {
        setForm({ amount: '', entry_date: getIndiaDate(), payment_mode: 'CASH', note: '', product_id: '' });
        setProductQuery('');
        setProductOpen(false);
        setEntryType(type);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setSubmitting(true);
        try {
            const payload = {
                type: entryType,
                amount: Number(form.amount),
                entry_date: form.entry_date,
                note: form.note || undefined,
            };
            if (entryType === 'PAYMENT') payload.payment_mode = form.payment_mode;
            if (entryType === 'CREDIT_GIVEN' && form.product_id) payload.product_id = Number(form.product_id);
            await api.post(`/api/customers/${id}/entries`, payload);
            setEntryType(null);
            setNotification({ type: 'success', message: entryType === 'PAYMENT' ? 'Payment recorded' : 'Credit recorded' });
            fetchLedger();
        } catch (err) {
            setNotification({ type: 'error', message: err.response?.data?.message || 'Failed to save entry. Please try again.' });
        } finally {
            setSubmitting(false);
        }
    };

    const reverseEntry = async (entry) => {
        setSubmitting(true);
        try {
            await api.post(`/api/customers/${id}/entries/${entry.id}/reverse`, {});
            setNotification({ type: 'success', message: 'Entry reversed' });
            fetchLedger();
        } catch (err) {
            setNotification({ type: 'error', message: err.response?.data?.message || 'Failed to reverse entry.' });
        } finally {
            setSubmitting(false);
        }
    };

    const handleReverseClick = (entry) => {
        setConfirmation({
            isOpen: true,
            title: 'Reverse Entry',
            message: `Reverse this ${TYPE_LABELS[entry.type].toLowerCase()} of ${formatRupees(entry.amount)}? A new opposite entry is added; the original stays in the history.`,
            action: () => reverseEntry(entry),
            isDanger: true
        });
    };

    const filteredProducts = products.filter(p =>
        p.name.toLowerCase().includes(productQuery.trim().toLowerCase())
    );
    const selectProduct = (p) => {
        setForm({ ...form, product_id: String(p.id) });
        setProductQuery(p.name);
        setProductOpen(false);
    };
    const clearProduct = () => {
        setForm({ ...form, product_id: '' });
        setProductQuery('');
    };

    const canAdd = customer?.is_active;
    const history = [...entries].reverse(); // newest first for reading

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

            <Link to="/customers" className="inline-flex items-center text-sm text-blue-600 hover:text-blue-800">
                <ArrowLeft className="w-4 h-4 mr-1" /> Back to customers
            </Link>

            <div className="bg-slate-50/80 rounded-xl shadow-sm border border-slate-200 p-4 md:p-6 flex flex-col sm:flex-row gap-4 sm:justify-between sm:items-center">
                <div>
                    <h2 className="text-2xl md:text-3xl font-extrabold text-gray-900 tracking-tight">
                        {customer?.name || (loading ? 'Loading…' : 'Customer')}
                        {customer && !customer.is_active && <span className="ml-3 px-2 text-xs font-semibold rounded-full bg-red-100 text-red-800 align-middle">Deleted</span>}
                    </h2>
                    {customer?.mobile && <p className="text-sm text-gray-500 mt-1">{customer.mobile}</p>}
                </div>
                <div className="sm:text-right">
                    <p className="text-sm font-medium text-gray-500">Balance owed</p>
                    <p className={`text-3xl font-extrabold ${balance > 0 ? 'text-red-600' : 'text-green-600'}`}>{formatRupees(balance)}</p>
                </div>
            </div>

            {canAdd && (
                <div className="flex flex-col sm:flex-row gap-3">
                    <button onClick={() => openEntryModal('PAYMENT')} disabled={balance <= 0}
                        className="flex items-center justify-center px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed">
                        <Wallet className="w-5 h-5 mr-2" /> Record Payment
                    </button>
                    <button onClick={() => openEntryModal('CREDIT_GIVEN')}
                        className="flex items-center justify-center px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700">
                        <Plus className="w-5 h-5 mr-2" /> Add Credit
                    </button>
                </div>
            )}

            <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200">
                    <thead className="bg-blue-50 border-b border-blue-100">
                        <tr>
                            <th className="px-4 py-3 text-left text-sm font-bold text-blue-800 uppercase tracking-wide">Date</th>
                            <th className="px-4 py-3 text-left text-sm font-bold text-blue-800 uppercase tracking-wide">Type</th>
                            <th className="px-4 py-3 text-left text-sm font-bold text-blue-800 uppercase tracking-wide">Note</th>
                            <th className="px-4 py-3 text-left text-sm font-bold text-blue-800 uppercase tracking-wide">Added By</th>
                            <th className="px-4 py-3 text-right text-sm font-bold text-blue-800 uppercase tracking-wide">Amount</th>
                            <th className="px-4 py-3 text-right text-sm font-bold text-blue-800 uppercase tracking-wide">Balance</th>
                            <th className="px-4 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Action</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                        {!loading && history.length === 0 && (
                            <tr><td colSpan="7" className="px-6 py-8 text-center text-gray-500">No entries yet</td></tr>
                        )}
                        {history.map((e) => (
                            <tr key={e.id} className={e.is_reversed || e.type === 'REVERSAL' ? 'bg-gray-50 text-gray-400' : 'hover:bg-gray-50'}>
                                <td className="px-4 py-3 text-sm whitespace-nowrap">{formatShortDate(e.entry_date)}</td>
                                <td className="px-4 py-3 text-sm whitespace-nowrap">
                                    {TYPE_LABELS[e.type]}
                                    {e.payment_mode && <span className="ml-1 text-xs text-gray-500">({e.payment_mode})</span>}
                                    {e.is_reversed && <span className="ml-2 text-xs font-semibold text-amber-600">Reversed</span>}
                                </td>
                                <td className="px-4 py-3 text-sm whitespace-pre-wrap break-words max-w-xs">
                                    {e.product_name && <span className="mr-2 px-2 py-0.5 text-xs font-semibold rounded-full bg-blue-100 text-blue-800">{e.product_name}</span>}
                                    {e.note || (e.product_name ? '' : '—')}
                                </td>
                                <td className="px-4 py-3 text-sm whitespace-nowrap">{e.created_by_name || '—'}</td>
                                <td className={`px-4 py-3 text-sm text-right font-medium whitespace-nowrap ${e.signed_amount > 0 ? 'text-red-600' : 'text-green-600'}`}>
                                    {e.signed_amount > 0 ? '+' : '−'}{formatRupees(e.amount)}
                                </td>
                                <td className="px-4 py-3 text-sm text-right font-semibold whitespace-nowrap">{formatRupees(e.running_balance)}</td>
                                <td className="px-4 py-3 text-center">
                                    {canAdd && e.type !== 'REVERSAL' && !e.is_reversed && (
                                        <button onClick={() => handleReverseClick(e)} className="text-amber-600 hover:text-amber-800" title="Reverse entry" aria-label="Reverse entry">
                                            <Undo2 className="w-4 h-4" />
                                        </button>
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
                        <h3 className="text-lg font-bold mb-1">{entryType === 'PAYMENT' ? 'Record Payment' : 'Add Credit'}</h3>
                        {entryType === 'PAYMENT' && <p className="text-sm text-gray-500 mb-4">Currently owed: {formatRupees(balance)}</p>}
                        <form onSubmit={handleSubmit} className="space-y-4">
                            <div>
                                <label className="block text-sm font-medium text-gray-700">Amount (₹)</label>
                                <input
                                    type="number" min="0.01" step="0.01"
                                    max={entryType === 'PAYMENT' ? balance : undefined}
                                    value={form.amount}
                                    onChange={e => setForm({ ...form, amount: e.target.value })}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2"
                                    required autoFocus
                                />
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
                            {entryType === 'CREDIT_GIVEN' && (
                                <div className="relative">
                                    <label className="block text-sm font-medium text-gray-700">Product (optional)</label>
                                    <div className="mt-1 flex">
                                        <input
                                            type="text"
                                            value={productQuery}
                                            placeholder="Search product, or leave blank for plain money"
                                            onChange={e => {
                                                setProductQuery(e.target.value);
                                                setForm({ ...form, product_id: '' });
                                                setProductOpen(true);
                                            }}
                                            onFocus={() => setProductOpen(true)}
                                            onBlur={() => setTimeout(() => setProductOpen(false), 150)}
                                            className="block w-full border border-gray-300 rounded-md shadow-sm p-2"
                                        />
                                        {(form.product_id || productQuery) && (
                                            <button type="button" onClick={clearProduct} className="ml-2 px-3 border border-gray-300 rounded-md text-gray-600 hover:bg-gray-50" aria-label="Clear product">✕</button>
                                        )}
                                    </div>
                                    {productOpen && (
                                        <ul className="absolute z-10 mt-1 w-full max-h-48 overflow-y-auto bg-white border border-gray-200 rounded-md shadow-lg">
                                            {filteredProducts.length === 0 ? (
                                                <li className="px-3 py-2 text-sm text-gray-500">No matching products</li>
                                            ) : filteredProducts.map(p => (
                                                <li key={p.id}
                                                    onMouseDown={() => selectProduct(p)}
                                                    className="px-3 py-2 text-sm cursor-pointer hover:bg-blue-50">
                                                    {p.name}{p.unit ? <span className="text-gray-400"> · {p.unit}</span> : null}
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </div>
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
                                <button type="button" onClick={() => setEntryType(null)} className="px-4 py-2 border border-gray-300 rounded-md text-gray-700 hover:bg-gray-50">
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
                confirmText="Reverse"
            />
        </div>
    );
};

export default CustomerLedger;
