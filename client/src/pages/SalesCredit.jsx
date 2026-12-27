import { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/axios';
import { Plus, Search, Wallet, Pencil, Trash2, ChevronsLeft, ChevronsRight, Users, CalendarDays } from 'lucide-react';
import Notification from '../components/Notification';
import InlineLoader from '../components/InlineLoader';
import ConfirmationModal from '../components/ConfirmationModal';
import ProductPicker from '../components/ProductPicker';
import { formatRupees, PAYMENT_MODES } from '../utils/constants';
import { balanceTextClass, balanceAvatarClass, formatBalance } from '../utils/balance';
import { formatShortDate, getIndiaDate } from '../utils/dateUtils';
import { useAuth } from '../context/AuthContext';
import { fetchAllPages } from '../utils/fetchAllPages';

const LIST_FETCH_SIZE = 100; // the server's largest page; the whole list is read in pages of this size and shown in one scrolling list
const SEARCH_DEBOUNCE_MS = 300;
const emptyForm = () => ({ amount: '', entry_date: getIndiaDate(), payment_mode: 'CASH', note: '', products: [] });

const TYPE_LABELS = { OPENING: 'Opening balance', CREDIT_GIVEN: 'Credit given', PAYMENT: 'Payment received', REVERSAL: 'Reversal' };

const toPayloadProducts = (items) => items.map(({ id, quantity }) => (
    quantity === '' ? { product_id: id } : { product_id: id, quantity: Number(quantity) }
));

// Salesperson view of customer credit: find a customer, read the ledger, record a payment collected or a
// credit given, and edit or delete their own entries where the server marks them `can_edit` (today's until
// the shift is finalized, or a date an admin has unlocked); an edit may move an entry to another open date. There is no add-customer here. Entries default to today; the salesperson may pick an earlier date (never a future one). When today's credit is locked everything is read-only; a locked past date blocks saving too.
const SalesCredit = () => {
    const shiftId = useAuth()?.user?.shift?.id ?? null;
    // Credit entries stop once this shift's credit lock is on (or the whole day is locked); the server enforces it, this only explains it.
    const [creditLocked, setCreditLocked] = useState(false);
    const [search, setSearch] = useState('');
    const [customers, setCustomers] = useState([]);
    const [listLoading, setListLoading] = useState(true);
    const [selected, setSelected] = useState(null); // { id, name }
    const [listCollapsed, setListCollapsed] = useState(false); // shrink the list to a thin rail
    const [notification, setNotification] = useState(null);

    const [ledger, setLedger] = useState(null);
    const [ledgerLoading, setLedgerLoading] = useState(false);

    const [products, setProducts] = useState([]);
    const [entryType, setEntryType] = useState(null); // 'PAYMENT' | 'CREDIT_GIVEN' | null
    const [form, setForm] = useState(emptyForm);
    const [submitting, setSubmitting] = useState(false);
    const [editing, setEditing] = useState(null); // the own entry being edited, or null when adding
    const [deleting, setDeleting] = useState(null); // the own entry awaiting delete confirmation

    // Whether customer credit is closed for a date: this shift's credit lock, or the whole day locked (by an admin or the auto-lock).
    // Status is informational (the server still refuses a locked save), so one failing lookup must not hide the other.
    const readLocked = useCallback((date) => {
        const read = (url) => api.get(url).then((res) => res?.data).catch(() => null);
        return Promise.all([read(`/api/inventory/lock/shift-lock/${date}`), read(`/api/inventory/lock/${date}`)])
            .then(([shiftLocks, dayLock]) => {
                const mine = Array.isArray(shiftLocks) ? shiftLocks.find(sl => sl.shift_id === shiftId) : null;
                return Boolean(mine?.credit_locked) || Boolean(dayLock?.is_locked);
            });
    }, [shiftId]);

    useEffect(() => { readLocked(getIndiaDate()).then(setCreditLocked); }, [readLocked]);

    // The date picked in the form may be a locked day even when today is open: look it up and block saving.
    const [dateLocked, setDateLocked] = useState(false);
    useEffect(() => {
        if (!entryType) return undefined;
        const date = form.entry_date;
        // The date an edited entry already has was marked editable by the server.
        if (date === editing?.entry_date) { setDateLocked(false); return undefined; }
        if (date === getIndiaDate()) { setDateLocked(creditLocked); return undefined; }
        let stale = false;
        readLocked(date).then((locked) => { if (!stale) setDateLocked(locked); });
        return () => { stale = true; };
    }, [entryType, editing, form.entry_date, creditLocked, readLocked]);

    // No pages: every matching customer is read (100 at a time) into one scrolling list. Only the newest request updates the screen.
    const latestFetch = useRef(0);
    const fetchCustomers = useCallback(async (term) => {
        const mine = ++latestFetch.current;
        try {
            const params = { search: term || undefined, limit: LIST_FETCH_SIZE };
            const first = await api.get('/api/sales-credit/customers', { params: { ...params, page: 1 } });
            const rows = [...(first.data.customers || [])];
            const totalPages = first.data.pagination?.totalPages ?? 1;
            for (let pageNo = 2; pageNo <= totalPages; pageNo += 1) {
                const more = await api.get('/api/sales-credit/customers', { params: { ...params, page: pageNo } });
                rows.push(...(more.data.customers || []));
            }
            if (mine === latestFetch.current) setCustomers(rows);
        } catch (err) {
            if (mine === latestFetch.current) setNotification({ type: 'error', message: err.response?.data?.message || 'Failed to load customers. Please refresh.' });
        } finally {
            if (mine === latestFetch.current) setListLoading(false);
        }
    }, []);

    useEffect(() => {
        const timer = setTimeout(() => fetchCustomers(search.trim()), SEARCH_DEBOUNCE_MS);
        return () => clearTimeout(timer);
    }, [search, fetchCustomers]);

    // No pages: every entry (newest first) is read 100 at a time into one scrolling table; only the newest request updates the screen.
    const latestLedgerFetch = useRef(0);
    const fetchLedger = useCallback(async () => {
        if (!selected) return;
        const mine = ++latestLedgerFetch.current;
        setLedgerLoading(true);
        try {
            const { first, rows } = await fetchAllPages(
                (page) => api.get(`/api/sales-credit/customers/${selected.id}/ledger`, { params: { page, limit: LIST_FETCH_SIZE } }),
                (data) => data.entries,
            );
            if (mine === latestLedgerFetch.current) setLedger({ ...first, entries: rows });
        } catch (err) {
            if (mine === latestLedgerFetch.current) setNotification({ type: 'error', message: err.response?.data?.message || 'Failed to load ledger. Please refresh.' });
        } finally {
            if (mine === latestLedgerFetch.current) setLedgerLoading(false);
        }
    }, [selected]);

    useEffect(() => { fetchLedger(); }, [fetchLedger]);

    useEffect(() => {
        api.get('/api/products')
            .then(res => setProducts(res.data))
            .catch(() => setProducts([])); // products are optional on a credit
    }, []);

    const openCustomer = (c) => { setSelected(c); setLedger(null); };

    const openEntry = (type) => { if (creditLocked) return; setForm(emptyForm()); setEditing(null); setEntryType(type); };
    const openEdit = (e) => {
        setForm({
            amount: String(e.amount),
            entry_date: e.entry_date,
            payment_mode: e.payment_mode || 'CASH',
            note: e.note || '',
            products: (e.products || []).map(p => ({ id: p.id, quantity: p.quantity == null ? '' : String(p.quantity) })),
        });
        setEditing(e);
        setEntryType(e.type);
    };
    const closeEntry = () => { setEntryType(null); setEditing(null); setDateLocked(false); setForm(emptyForm()); };

    const balance = ledger?.balance ?? 0;
    // While editing a payment, its own amount counts as still owed.
    const owed = Math.max(editing && entryType === 'PAYMENT' ? Number((balance + editing.amount).toFixed(2)) : balance, 0);
    // Anything typed above what is owed is kept as an advance: shown to the salesperson and sent as allow_excess.
    const typedAmount = Number(form.amount) || 0;
    // (An edit that leaves the amount alone adds no new excess.)
    const excess = entryType === 'PAYMENT' && typedAmount !== editing?.amount ? Math.max(Number((typedAmount - owed).toFixed(2)), 0) : 0;

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (submitting || dateLocked) return;
        setSubmitting(true);
        try {
            if (editing) {
                const changes = { amount: Number(form.amount), note: form.note.trim() };
                if (form.entry_date !== editing.entry_date) changes.entry_date = form.entry_date;
                if (entryType === 'PAYMENT') {
                    changes.payment_mode = form.payment_mode;
                    if (excess > 0) changes.allow_excess = true;
                } else changes.products = toPayloadProducts(form.products); // an empty list clears the products
                await api.put(`/api/sales-credit/customers/${selected.id}/entries/${editing.id}`, changes);
                setNotification({ type: 'success', message: 'Entry updated' });
                closeEntry();
                fetchLedger();
                fetchCustomers(search.trim());
                return;
            }
            const payload = { type: entryType, amount: Number(form.amount), entry_date: form.entry_date };
            if (form.note.trim()) payload.note = form.note.trim();
            if (entryType === 'PAYMENT') {
                payload.payment_mode = form.payment_mode;
                if (excess > 0) payload.allow_excess = true;
            }
            else if (form.products.length > 0) payload.products = toPayloadProducts(form.products);

            await api.post(`/api/sales-credit/customers/${selected.id}/entries`, payload);
            setNotification({ type: 'success', message: entryType === 'PAYMENT' ? 'Payment recorded' : 'Credit recorded' });
            closeEntry();
            fetchLedger();
            fetchCustomers(search.trim()); // keep the list's balance current
        } catch (err) {
            setNotification({ type: 'error', message: err.response?.data?.message || 'Failed to save entry. Please try again.' });
        } finally {
            setSubmitting(false);
        }
    };

    const handleDelete = async (entry) => {
        try {
            await api.delete(`/api/sales-credit/customers/${selected.id}/entries/${entry.id}`);
            setNotification({ type: 'success', message: 'Entry deleted' });
        } catch (err) {
            setNotification({ type: 'error', message: err.response?.data?.message || 'Failed to delete entry. Please try again.' });
        }
        fetchLedger(); // also refreshes which entries are still editable
        fetchCustomers(search.trim());
    };

    // Products already on the edited entry stay selectable even if switched off since.
    const pickerProducts = [...products, ...(editing?.products || []).filter(p => !products.some(x => x.id === p.id))]
        .map(p => ({ id: p.id, name: p.name, unit: p.unit }));

    return (
        <div className="space-y-4">
            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-3 sm:p-4 md:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                    <h2 className="text-xl sm:text-2xl md:text-3xl font-extrabold text-gray-900 tracking-tight">Customer Credit</h2>
                    <p className="text-xs sm:text-sm text-gray-500 mt-1">Pick a customer to record a payment or credit. You can edit or delete your own entries of today until you finalize your shift.</p>
                </div>
                <Link to="/sales-credit/daily-summary"
                    className="flex items-center justify-center whitespace-nowrap text-sm sm:text-base px-4 py-2 bg-white text-blue-700 border border-blue-200 rounded-lg hover:bg-blue-50">
                    <CalendarDays className="w-4 h-4 sm:w-5 sm:h-5 mr-2" /> Daily Summary
                </Link>
            </div>

            {creditLocked && (
                <div role="status" className="bg-red-50 border border-red-200 text-red-700 px-4 py-2 rounded-lg text-sm font-medium">
                    Customer credit is locked for your shift today. Everything here is read-only: you can view customers and ledgers, but cannot record, edit or delete payments or credit — contact admin to unlock.
                </div>
            )}

            <div className="flex flex-row gap-2 sm:gap-4 items-start">
                {/* Left: customer list — same side-by-side layout as the admin page. */}
                <aside aria-label="Customers" className={`${listCollapsed ? 'w-12 sm:w-14' : 'w-[44%] sm:w-72 xl:w-96'} shrink-0 lg:sticky lg:top-4`}>
                    {listCollapsed && (
                        <button type="button" onClick={() => setListCollapsed(false)} title="Expand customer list" aria-label="Expand customer list"
                            className="flex w-12 sm:w-14 min-h-[12rem] py-4 flex-col items-center justify-center gap-3 bg-slate-700 rounded-xl shadow-sm text-white hover:bg-slate-800">
                            <ChevronsRight className="w-6 h-6" /><span className="text-[11px] font-semibold tracking-wide [writing-mode:vertical-rl]">Customers</span>
                        </button>
                    )}
                    <div className={`${listCollapsed ? 'hidden' : 'flex'} bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden flex-col`}>
                        <div className="p-2 sm:p-3 border-b border-gray-200">
                            <div className="flex items-center gap-1 sm:gap-2">
                                <div className="relative flex-1 min-w-0">
                                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                                        <Search className="h-5 w-5 text-gray-400" aria-hidden="true" />
                                    </div>
                                    <input
                                        type="search" value={search} onChange={e => setSearch(e.target.value)}
                                        placeholder="Search customer by name" aria-label="Search customers"
                                        className="block w-full pl-9 sm:pl-10 pr-2 sm:pr-3 py-2 text-sm sm:text-base border border-gray-300 rounded-lg focus:ring-blue-500 focus:border-blue-500"
                                    />
                                </div>
                                <button type="button" onClick={() => setListCollapsed(true)} title="Collapse customer list" aria-label="Collapse customer list"
                                    className="shrink-0 inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-slate-700 text-white shadow-sm hover:bg-slate-800 disabled:opacity-50">
                                    <ChevronsLeft className="w-5 h-5" /><span className="text-sm font-semibold">Hide</span>
                                </button>
                            </div>
                        </div>
                        <ul className="divide-y divide-gray-100 overflow-y-auto overscroll-contain min-h-[18rem] max-h-[70vh]" aria-label="Customer list">
                            {listLoading && <li><InlineLoader message="Loading customers…" /></li>}
                            {!listLoading && customers.length === 0 && (
                                <li className="px-6 py-8 text-center text-gray-500">{search.trim() ? 'No customers match your search' : 'No customers yet'}</li>
                            )}
                            {customers.map(c => {
                                const isOpen = selected?.id === c.id;
                                return (
                                    <li key={c.id}>
                                        <button type="button" onClick={() => openCustomer(c)} aria-current={isOpen ? 'true' : undefined}
                                            className={`w-full flex flex-col items-start sm:flex-row sm:items-center gap-1 sm:gap-3 px-2 sm:px-4 py-2 sm:py-3 text-left border-l-4 ${isOpen ? 'bg-blue-50 border-blue-600' : 'border-transparent hover:bg-gray-50'}`}>
                                            <span aria-hidden="true" className={`shrink-0 w-9 h-9 rounded-full hidden sm:flex items-center justify-center text-xs font-bold ${balanceAvatarClass(c.balance)}`}>
                                                {c.name.trim().slice(0, 2).toUpperCase()}
                                            </span>
                                            <span className="min-w-0 w-full sm:w-auto sm:flex-1">
                                                <span className="block font-semibold text-gray-900 truncate">{c.name}</span>
                                                {c.mobile && <span className="block text-xs sm:text-sm text-gray-500 truncate">{c.mobile}</span>}
                                            </span>
                                            <span className={`shrink-0 text-sm font-bold sm:text-right ${balanceTextClass(c.balance)}`}>{formatBalance(c.balance)}</span>
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    </div>
                </aside>

                {/* Right: the open customer — balance, Record Payment / Add Credit and the read-only ledger. */}
                <section aria-label="Customer ledger" className="min-w-0 flex-1">
                    {!selected ? (
                        <div className="bg-white rounded-xl shadow-sm border border-dashed border-gray-300 p-10 text-center text-gray-500">
                            <Users className="w-10 h-10 mx-auto mb-3 text-gray-300" />
                            <p className="font-semibold text-gray-700">Select a customer</p>
                            <p className="text-sm mt-1">Their balance, payments and credit will appear here.</p>
                        </div>
                    ) : (
                        <div className="space-y-4">
                            <div className="bg-slate-50/80 rounded-xl shadow-sm border border-slate-200 p-4 md:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                                <div>
                                    <h2 className="text-xl sm:text-2xl font-extrabold text-gray-900 tracking-tight break-words">{selected.name}</h2>
                                    {selected.mobile && (
                                        <p className="text-sm text-gray-600 mt-0.5">
                                            <a href={`tel:${selected.mobile.replace(/[^\d+]/g, '')}`} className="text-blue-700 hover:underline">{selected.mobile}</a>
                                        </p>
                                    )}
                                </div>
                                <div className="sm:text-right">
                                    <p className="text-sm text-gray-500 flex items-center gap-1 sm:justify-end">
                                        <Wallet className="w-4 h-4" aria-hidden="true" /> {balance < 0 ? 'Advance held' : 'Balance owed'}
                                    </p>
                                    <p className={`text-2xl sm:text-3xl font-extrabold break-words ${balanceTextClass(balance)}`} data-testid="balance">{formatBalance(balance)}</p>
                                </div>
                            </div>

                            <div className="flex flex-col sm:flex-row gap-3">
                                <button type="button" onClick={() => openEntry('PAYMENT')} disabled={!ledger || creditLocked}
                                    className="flex items-center justify-center whitespace-nowrap px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed">
                                    <Wallet className="w-5 h-5 mr-2" /> Record Payment
                                </button>
                                <button type="button" onClick={() => openEntry('CREDIT_GIVEN')} disabled={!ledger || creditLocked}
                                    className="flex items-center justify-center whitespace-nowrap px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed">
                                    <Plus className="w-5 h-5 mr-2" /> Add Credit
                                </button>
                            </div>

                        <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-auto overscroll-contain max-h-[70vh]" aria-label="Ledger entries" tabIndex={0}>
                            <table className="min-w-full divide-y divide-gray-200">
                                <thead className="bg-blue-50 border-b border-blue-100 sticky top-0 z-10">
                                    <tr>
                                        {['Date', 'Type', 'Products', 'Note', 'Added By'].map(h => (
                                            <th key={h} className="px-4 py-3 text-left text-sm font-bold text-blue-800 uppercase tracking-wide">{h}</th>
                                        ))}
                                        <th className="px-4 py-3 text-right text-sm font-bold text-blue-800 uppercase tracking-wide">Amount</th>
                                        <th className="px-4 py-3 text-right text-sm font-bold text-blue-800 uppercase tracking-wide">Balance</th>
                                        <th className="px-4 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-200">
                                    {ledgerLoading && !ledger && <tr><td colSpan="8"><InlineLoader message="Loading ledger…" /></td></tr>}
                                    {ledger && ledger.entries.length === 0 && (
                                        <tr><td colSpan="8" className="px-6 py-8 text-center text-gray-500">No entries yet</td></tr>
                                    )}
                                    {ledger?.entries.map(e => (
                                        <tr key={e.id} data-locked={!e.can_edit}
                                            className={`${e.is_reversed || e.type === 'REVERSAL' ? 'bg-gray-50 text-gray-400' : ''} ${e.can_edit ? '' : 'font-bold [&_*]:font-bold'}`}>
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
                                            <td className="px-4 py-3 text-center">
                                                {e.can_edit && (
                                                    <div className="flex items-center justify-center gap-3">
                                                        <button type="button" onClick={() => openEdit(e)} className="text-blue-600 hover:text-blue-800" title="Edit entry" aria-label="Edit entry">
                                                            <Pencil className="w-4 h-4" />
                                                        </button>
                                                        <button type="button" onClick={() => setDeleting(e)} className="text-red-600 hover:text-red-800" title="Delete entry" aria-label="Delete entry">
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
                        </div>
                    )}
                </section>
            </div>

            {entryType && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
                    <div className="bg-white rounded-lg p-6 md:p-8 max-w-md w-full max-h-[90vh] overflow-y-auto">
                        <h3 className="text-lg font-bold mb-1">{editing ? (entryType === 'PAYMENT' ? 'Edit Payment' : 'Edit Credit') : (entryType === 'PAYMENT' ? 'Record Payment' : 'Add Credit')}</h3>
                        <p className="text-sm text-gray-500 mb-4">
                            {selected.name}
                            {entryType === 'PAYMENT' && ` — ${balance < 0 ? `advance held ${formatRupees(-balance)}` : owed > 0 ? `owes ${formatRupees(owed)}` : 'owes nothing'}`}
                        </p>
                        <form onSubmit={handleSubmit} className="space-y-4">
                            <div>
                                <label htmlFor="sales-entry-date" className="block text-sm font-medium text-gray-700">Date</label>
                                <input
                                    id="sales-entry-date" type="date" max={getIndiaDate()}
                                    value={form.entry_date} onChange={e => setForm({ ...form, entry_date: e.target.value })}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2" required
                                />
                                {dateLocked && (
                                    <p role="alert" className="mt-1 text-sm font-medium text-red-700">This date is locked. Pick another date or contact admin.</p>
                                )}
                            </div>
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
                            <p className="text-xs text-gray-500">{editing ? 'You can move it to another date that is open for you.' : 'You can edit or delete it while its date is open for you.'}</p>
                            <div className="flex justify-end space-x-3">
                                <button type="button" onClick={closeEntry} className="px-4 py-2 border border-gray-300 rounded-md text-gray-700 hover:bg-gray-50">Cancel</button>
                                <button type="submit" disabled={submitting || dateLocked} className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50">Save</button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            <ConfirmationModal
                isOpen={Boolean(deleting)}
                onClose={() => setDeleting(null)}
                onConfirm={() => handleDelete(deleting)}
                title="Delete Entry"
                message={deleting ? `Delete this ${TYPE_LABELS[deleting.type].toLowerCase()} of ${formatRupees(deleting.amount)}? This cannot be undone.` : ''}
                isDanger
                confirmText="Delete"
            />

            {notification && (
                <Notification type={notification.type} message={notification.message} onClose={() => setNotification(null)} />
            )}
        </div>
    );
};

export default SalesCredit;
