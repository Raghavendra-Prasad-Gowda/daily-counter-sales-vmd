import { useState, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle, Search, X } from 'lucide-react';
import api from '../api/axios';
import Notification from '../components/Notification';
import InlineLoader from '../components/InlineLoader';
import ConfirmationModal from '../components/ConfirmationModal';
import BulkItemsSheet from '../components/BulkItemsSheet';
import { formatRupees, PAYMENT_MODES } from '../utils/constants';
import { balanceTextClass, formatBalance } from '../utils/balance';
import { getIndiaDate, formatShortDate } from '../utils/dateUtils';
import { fetchAllPages } from '../utils/fetchAllPages';
import { readCreditLock } from '../utils/creditLock';
import { useAuth } from '../context/AuthContext';

const MAX_CUSTOMERS = 50; // the server's limit per save
const LIST_FETCH_SIZE = 100;
const CREDIT = 'CREDIT_GIVEN';
const PAYMENT = 'PAYMENT';

const cleanAmount = (text) => text.replace(/[^0-9.]/g, '').replace(/^(\d*\.?\d{0,2}).*$/, '$1');
const paise = (rupees) => Math.round((Number(rupees) || 0) * 100);
const emptyRow = (customer) => ({ customer, amount: '', mode: 'CASH', items: [], note: '' });

const ModeButtons = ({ value, onPick, label }) => (
    <div role="group" aria-label={label} className="flex gap-2">
        {PAYMENT_MODES.map(m => (
            <button key={m.value} type="button" aria-pressed={value === m.value} onClick={() => onPick(m.value)}
                className={`min-h-[44px] px-4 rounded-lg border text-sm font-semibold ${value === m.value ? 'bg-slate-800 border-slate-800 text-white' : 'bg-white border-gray-300 text-gray-700'}`}>
                {m.label}
            </button>
        ))}
    </div>
);

/**
 * Credit or recovery for many customers at once: search and add each customer, type the amounts, check them and
 * save them together (all or none). One type and one date per save. `salesperson` uses the salesperson endpoints
 * and date locks; otherwise the admin ones.
 */
const BulkEntry = ({ salesperson = false }) => {
    const base = salesperson ? '/api/sales-credit' : '/api/customers';
    const home = salesperson ? '/sales-credit' : '/customers';
    const listUrl = salesperson ? '/api/sales-credit/customers' : '/api/customers';
    const navigate = useNavigate();
    const shiftId = useAuth()?.user?.shift?.id ?? null;

    const [customers, setCustomers] = useState(null); // null while loading
    const [products, setProducts] = useState([]);
    const [type, setType] = useState(CREDIT);
    const [date, setDate] = useState(getIndiaDate());
    const [rows, setRows] = useState([]);
    const [allMode, setAllMode] = useState('CASH');
    const [query, setQuery] = useState('');
    const [finding, setFinding] = useState(false);
    const [sheetId, setSheetId] = useState(null);
    const [step, setStep] = useState('entry'); // 'entry' | 'review' | 'saved'
    const [failure, setFailure] = useState(null); // { customerId?, message } — why the last save was refused
    const [saving, setSaving] = useState(false);
    const [locked, setLocked] = useState(false);
    const [confirmation, setConfirmation] = useState(null);
    const [notification, setNotification] = useState(null);

    const loadCustomers = useCallback(async () => {
        try {
            const params = salesperson ? {} : { include_inactive: false };
            const { rows: all } = await fetchAllPages(
                (page) => api.get(listUrl, { params: { ...params, page, limit: LIST_FETCH_SIZE } }),
                (data) => data.customers,
            );
            setCustomers(all);
            // Chosen customers take the fresh balance.
            setRows(prev => prev.map(r => ({ ...r, customer: all.find(c => c.id === r.customer.id) || r.customer })));
        } catch (err) {
            setCustomers(prev => prev || []);
            setNotification({ type: 'error', message: err.response?.data?.message || 'Failed to load customers. Please refresh.' });
        }
    }, [listUrl, salesperson]);

    useEffect(() => { loadCustomers(); }, [loadCustomers]);

    useEffect(() => {
        api.get('/api/products')
            .then(res => setProducts(Array.isArray(res.data) ? res.data : []))
            .catch(() => setProducts([])); // products are optional
    }, []);

    useEffect(() => {
        if (!salesperson) return undefined;
        let stale = false;
        readCreditLock(date, shiftId).then(value => { if (!stale) setLocked(value); });
        return () => { stale = true; };
    }, [salesperson, date, shiftId]);

    const recovery = type === PAYMENT;
    const hasTyped = rows.some(r => r.amount || r.note || r.items.length > 0);
    const dirty = step !== 'saved' && hasTyped;

    useEffect(() => {
        if (!dirty) return undefined;
        const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [dirty]);

    const update = (id, changes) => {
        setRows(prev => prev.map(r => (r.customer.id === id ? { ...r, ...changes } : r)));
        setFailure(prev => (prev?.customerId === id ? null : prev));
    };
    const drop = (id) => {
        setRows(prev => prev.filter(r => r.customer.id !== id));
        setFailure(prev => (prev?.customerId === id ? null : prev));
    };
    const add = (customer) => {
        setRows(prev => [...prev, { ...emptyRow(customer), mode: allMode }]);
        setQuery('');
    };

    // Enter (the keyboard's "next" key) moves to the next customer's amount.
    const nextAmount = (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const boxes = [...document.querySelectorAll('input[data-amount]')];
        const next = boxes[boxes.indexOf(e.currentTarget) + 1];
        if (next) next.focus();
        else e.currentTarget.blur();
    };

    const switchType = (next) => {
        if (next === type) return;
        const apply = () => {
            setType(next);
            setRows(prev => prev.map(r => ({ ...emptyRow(r.customer), mode: allMode })));
            setFailure(null);
        };
        if (!hasTyped) return apply();
        setConfirmation({
            title: 'Clear the amounts?',
            message: 'One save holds only credit or only recovery. The amounts, items and notes you typed will be cleared; the customers stay.',
            confirmText: 'Clear and switch',
            onConfirm: apply,
        });
    };

    const leave = (e) => {
        if (!dirty) return;
        e.preventDefault();
        setConfirmation({
            title: 'Leave without saving?',
            message: 'The amounts you typed are not saved yet and will be lost.',
            confirmText: 'Leave',
            onConfirm: () => navigate(home),
        });
    };

    const changeDate = (value) => {
        if (!value) return;
        // iPad Safari does not enforce `max`.
        const today = getIndiaDate();
        if (value > today) setNotification({ type: 'info', message: "Future dates can't be selected. Showing today instead." });
        setDate(value > today ? today : value);
        setFailure(null);
    };

    // Per row: what is owed before and after, and how much of a recovery is more than owed (kept as advance).
    const view = rows.map(r => {
        const balance = r.customer.balance || 0;
        const amount = paise(r.amount) / 100;
        const after = (paise(balance) + (recovery ? -1 : 1) * paise(amount)) / 100;
        const excess = recovery ? Math.max(paise(amount) - Math.max(paise(balance), 0), 0) / 100 : 0;
        return { ...r, id: r.customer.id, balance, value: amount, after, excess };
    });
    const missing = view.filter(r => r.value <= 0).length;
    const total = view.reduce((sum, r) => sum + paise(r.value), 0) / 100;
    const split = PAYMENT_MODES
        .map(m => [m.label, view.filter(r => r.mode === m.value).reduce((sum, r) => sum + paise(r.value), 0) / 100])
        .filter(([, sum]) => sum > 0)
        .map(([label, sum]) => `${label} ${formatRupees(sum)}`)
        .join(' · ');
    const noun = (n) => (recovery ? (n === 1 ? 'recovery' : 'recoveries') : (n === 1 ? 'credit' : 'credits'));
    const productName = (id) => products.find(p => p.id === id);
    const itemText = (item) => {
        const p = productName(item.id);
        return p ? `${p.name}${item.quantity ? ` × ${item.quantity}` : ''}` : null;
    };

    const chosen = new Set(rows.map(r => r.customer.id));
    const term = query.trim().toLowerCase();
    const found = (customers || []).filter(c => !chosen.has(c.id)
        && (c.name.toLowerCase().includes(term) || (c.mobile || '').includes(term)));
    const full = rows.length >= MAX_CUSTOMERS;
    const blocked = view.length === 0 || missing > 0 || Boolean(failure?.customerId) || locked;
    const sheetRow = view.find(r => r.id === sheetId);

    const save = async () => {
        if (saving) return;
        setSaving(true);
        setFailure(null);
        const entries = view.map(r => {
            const entry = { customer_id: r.id, amount: r.value };
            if (r.note.trim()) entry.note = r.note.trim();
            if (recovery) {
                entry.payment_mode = r.mode;
                if (r.excess > 0) entry.allow_excess = true;
            } else if (r.items.length > 0) {
                entry.products = r.items.map(({ id, quantity }) => (
                    Number(quantity) > 0 ? { product_id: id, quantity: Number(quantity) } : { product_id: id }
                ));
            }
            return entry;
        });
        try {
            await api.post(`${base}/entries/bulk`, { type, entry_date: date, entries });
            setStep('saved');
        } catch (err) {
            setFailure(err.response
                ? { customerId: err.response.data?.customer_id, message: err.response.data?.message || 'Failed to save. Please try again.' }
                : { message: 'No reply from the server, so the save is not confirmed. Check a ledger before trying again; a repeat within 5 minutes is refused.' });
            setStep('entry');
        } finally {
            setSaving(false);
        }
    };

    const enterMore = () => {
        setRows([]);
        setStep('entry');
        loadCustomers();
    };

    const title = <h2 className="text-xl md:text-2xl font-extrabold text-gray-900">
        {step === 'review' ? `Check ${view.length} ${noun(view.length)}` : 'Bulk Entry'}
    </h2>;

    return (
        <div className={`max-w-3xl mx-auto space-y-3 ${step === 'entry' ? 'pb-24' : ''}`}>
            {notification && <Notification type={notification.type} message={notification.message} onClose={() => setNotification(null)} />}
            <ConfirmationModal isOpen={Boolean(confirmation)} title={confirmation?.title} message={confirmation?.message}
                confirmText={confirmation?.confirmText} onConfirm={() => confirmation.onConfirm()} onClose={() => setConfirmation(null)} />

            {step === 'saved' ? (
                <div role="status" className="bg-white rounded-xl border border-gray-200 shadow-sm p-10 text-center space-y-3">
                    <CheckCircle className="w-16 h-16 mx-auto text-green-600" />
                    <h2 className="text-2xl font-extrabold text-gray-900">{view.length} {noun(view.length)} saved</h2>
                    <p className="text-gray-600">{formatRupees(total)}{recovery && ` · ${split}`}</p>
                    <div className="flex justify-center gap-3 pt-2">
                        <Link to={home} className="min-h-[48px] px-5 flex items-center rounded-lg border border-gray-300 font-semibold text-gray-700">Back to Customer Credit</Link>
                        <button type="button" onClick={enterMore} className="min-h-[48px] px-6 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700">Enter more</button>
                    </div>
                </div>
            ) : (
                <>
                    <div className="flex items-center justify-between gap-3 bg-slate-50 rounded-xl border border-slate-200 p-3 md:p-4">
                        <div className="flex items-center gap-2 min-w-0">
                            {step === 'entry' && (
                                <Link to={home} onClick={leave} aria-label="Back to Customer Credit" className="w-11 h-11 shrink-0 flex items-center justify-center rounded-lg text-blue-700 hover:bg-blue-50">
                                    <ArrowLeft className="w-5 h-5" />
                                </Link>
                            )}
                            {title}
                        </div>
                        {step === 'entry' ? (
                            <input type="date" value={date} max={getIndiaDate()} onChange={e => changeDate(e.target.value)} aria-label="Entry date"
                                className="min-h-[44px] border border-gray-300 rounded-lg px-2 bg-white font-medium" />
                        ) : <span className="font-semibold text-gray-700 whitespace-nowrap">{formatShortDate(date)}</span>}
                    </div>

                    {locked && (
                        <div role="status" className="bg-red-50 border border-red-200 text-red-700 px-4 py-2 rounded-lg text-sm font-medium">
                            This date is locked for your shift. Pick another date or contact admin.
                        </div>
                    )}
                    {failure && (
                        <div role="alert" className="bg-red-50 border border-red-300 text-red-800 px-4 py-3 rounded-lg text-sm font-semibold">
                            {failure.customerId ? 'Nothing was saved. Fix the customer marked in red, then save again.' : failure.message}
                        </div>
                    )}
                </>
            )}

            {step === 'entry' && (
                <>
                    <div className="grid grid-cols-2 gap-1 p-1 bg-slate-200 rounded-xl">
                        <button type="button" aria-pressed={!recovery} onClick={() => switchType(CREDIT)}
                            className={`min-h-[44px] rounded-lg font-bold ${!recovery ? 'bg-red-700 text-white' : 'text-gray-700'}`}>Credit given</button>
                        <button type="button" aria-pressed={recovery} onClick={() => switchType(PAYMENT)}
                            className={`min-h-[44px] rounded-lg font-bold ${recovery ? 'bg-green-700 text-white' : 'text-gray-700'}`}>Recovery</button>
                    </div>

                    <div className="flex gap-2">
                        <div className="relative flex-1">
                            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                            <input type="text" value={query} disabled={full} aria-label="Search customer to add" placeholder="Search customer to add"
                                onFocus={() => setFinding(true)} onClick={() => setFinding(true)}
                                onChange={e => { setQuery(e.target.value); setFinding(true); }}
                                className="w-full min-h-[48px] border-2 border-blue-600 rounded-lg pl-9 pr-3 text-base disabled:border-gray-300 disabled:bg-gray-100" />
                        </div>
                        {finding && !full && (
                            <button type="button" onClick={() => { setFinding(false); setQuery(''); }} className="px-5 rounded-lg bg-blue-600 text-white font-semibold">Done</button>
                        )}
                    </div>
                    {full && <p className="text-sm font-medium text-gray-600">{MAX_CUSTOMERS} customers is the most one save can hold.</p>}
                    {finding && !full && (
                        <ul aria-label="Customers to add" className="bg-white border border-gray-300 rounded-lg shadow-lg max-h-72 overflow-y-auto divide-y divide-gray-100">
                            {customers === null && <li><InlineLoader message="Loading customers…" className="py-6" /></li>}
                            {customers !== null && found.length === 0 && <li className="p-3 text-sm text-gray-500">No more customers match.</li>}
                            {found.map(c => (
                                <li key={c.id}>
                                    <button type="button" onClick={() => add(c)} className="w-full min-h-[52px] flex items-center justify-between gap-3 px-3 py-1 text-left hover:bg-blue-50">
                                        <span className="min-w-0">
                                            <span className="block font-semibold text-gray-900 truncate">{c.name}</span>
                                            <span className={`block text-xs ${balanceTextClass(c.balance)}`}>{formatBalance(c.balance)}</span>
                                        </span>
                                        <span className="text-sm font-bold text-blue-700 whitespace-nowrap">+ Add</span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}

                    {recovery && (
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-gray-700">Paid by</span>
                            <ModeButtons label="Payment mode for all" value={allMode}
                                onPick={mode => { setAllMode(mode); setRows(prev => prev.map(r => ({ ...r, mode }))); }} />
                        </div>
                    )}
                    {view.length > 0 && missing > 0 && (
                        <p className="text-sm font-semibold text-red-700">{missing} without an amount. Enter it or remove the customer.</p>
                    )}

                    <ul aria-label="Added customers" className="bg-white rounded-xl border border-gray-200 shadow-sm divide-y divide-gray-200">
                        {view.length === 0 && <li className="p-8 text-center text-gray-500">Search above and tap a customer to add them.</li>}
                        {view.map(r => {
                            const failed = failure?.customerId === r.id;
                            const summary = r.items.map(itemText).filter(Boolean);
                            return (
                                <li key={r.id} aria-label={r.customer.name} className={`p-3 ${failed ? 'bg-red-50' : r.value > 0 ? 'bg-blue-50/60' : ''}`}>
                                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                                        <div className="w-full sm:w-auto sm:flex-1 min-w-0">
                                            <p className="font-semibold text-gray-900 truncate">{r.customer.name}</p>
                                            <p className="text-sm text-gray-600">
                                                {r.value > 0
                                                    ? <>{formatBalance(r.balance)} → <span className={`font-bold ${balanceTextClass(r.after)}`}>{formatBalance(r.after)}</span></>
                                                    : <span className={balanceTextClass(r.balance)}>{formatBalance(r.balance)}</span>}
                                            </p>
                                        </div>
                                        <div className="ml-auto flex items-center gap-2">
                                        {!recovery && (
                                            <button type="button" onClick={() => setSheetId(r.id)}
                                                className="min-h-[44px] px-2 sm:px-4 rounded-lg border border-gray-300 bg-white text-sm font-semibold text-blue-700 whitespace-nowrap">
                                                {r.items.length === 0 ? '+ Items' : `${r.items.length} ${r.items.length === 1 ? 'item' : 'items'}`}
                                            </button>
                                        )}
                                        {recovery && r.balance > 0 && (
                                            <button type="button" onClick={() => update(r.id, { amount: String(r.balance) })} aria-label={`Full amount for ${r.customer.name}`}
                                                className="min-h-[44px] px-3 sm:px-4 rounded-lg border border-green-300 bg-white text-sm font-semibold text-green-700">Full</button>
                                        )}
                                        <input type="text" inputMode="decimal" enterKeyHint="next" value={r.amount} placeholder="0" data-amount onKeyDown={nextAmount}
                                            aria-label={`Amount for ${r.customer.name}`}
                                            onChange={e => update(r.id, { amount: cleanAmount(e.target.value) })}
                                            className={`w-24 sm:w-36 min-h-[48px] border-2 rounded-lg px-2 text-right text-lg font-bold bg-white ${failed || r.value <= 0 ? 'border-red-400' : 'border-blue-600'}`} />
                                        <button type="button" onClick={() => drop(r.id)} aria-label={`Remove ${r.customer.name}`}
                                            className="w-11 h-11 shrink-0 flex items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-500">
                                            <X className="w-4 h-4" />
                                        </button>
                                        </div>
                                    </div>
                                    {recovery && r.value > 0 && (
                                        <div className="flex justify-end mt-2">
                                            <ModeButtons label={`Payment mode for ${r.customer.name}`} value={r.mode} onPick={mode => update(r.id, { mode })} />
                                        </div>
                                    )}
                                    {!recovery && summary.length > 0 && (
                                        <button type="button" onClick={() => setSheetId(r.id)}
                                            className="mt-2 w-full min-h-[44px] text-left px-3 py-2 rounded-lg border border-dashed border-blue-500 bg-white text-sm text-blue-900">
                                            {summary.slice(0, 2).join(', ')}{summary.length > 2 && ` +${summary.length - 2} more`}
                                        </button>
                                    )}
                                    {failed && <p className="mt-2 text-sm font-semibold text-red-800">{failure.message}</p>}
                                </li>
                            );
                        })}
                    </ul>

                    {/* Fixed, not sticky: the app frame's <main> is a scroll container, so sticky would leave this at the end of the list. */}
                    <div className="fixed bottom-0 left-0 right-0 lg:left-64 z-30 px-3 pb-3">
                    <div className="max-w-3xl mx-auto flex items-center justify-between gap-3 bg-white border border-gray-200 rounded-xl shadow-lg p-3">
                        <div className="min-w-0">
                            <p className="text-xl font-extrabold text-gray-900" data-testid="bulk-total">{formatRupees(total)}</p>
                            <p className="text-sm text-gray-600">{view.length} {view.length === 1 ? 'customer' : 'customers'}{recovery && split && ` · ${split}`}</p>
                        </div>
                        <button type="button" disabled={blocked} onClick={() => { setFinding(false); setStep('review'); }}
                            className="min-h-[52px] px-7 rounded-lg bg-blue-600 text-white text-lg font-bold disabled:bg-gray-200 disabled:text-gray-500">Review</button>
                    </div>
                    </div>
                </>
            )}

            {step === 'review' && (
                <>
                    <ul aria-label="Entries to save" className="bg-white rounded-xl border border-gray-200 shadow-sm divide-y divide-gray-200">
                        {view.map(r => (
                            <li key={r.id} className="flex items-center justify-between gap-4 p-3">
                                <div className="min-w-0">
                                    <p className="font-semibold text-gray-900 truncate">{r.customer.name}</p>
                                    <p className="text-sm text-gray-600">
                                        {recovery ? PAYMENT_MODES.find(m => m.value === r.mode).label : (r.items.map(itemText).filter(Boolean).join(', ') || 'No items')}
                                        {r.note.trim() && ` · ${r.note.trim()}`}
                                    </p>
                                </div>
                                <div className="text-right whitespace-nowrap">
                                    <p className={`text-lg font-extrabold ${recovery ? 'text-green-700' : 'text-red-700'}`}>{formatRupees(r.value)}</p>
                                    <p className="text-sm text-gray-600">{formatBalance(r.balance)} → {formatBalance(r.after)}</p>
                                </div>
                            </li>
                        ))}
                        <li className="flex items-baseline justify-between gap-3 p-4">
                            <span className="text-sm text-gray-600">{recovery ? split : 'Credit given'}</span>
                            <span className="text-2xl font-extrabold text-gray-900">{formatRupees(total)}</span>
                        </li>
                    </ul>
                    <div className="flex gap-3">
                        <button type="button" disabled={saving} onClick={() => setStep('entry')} className="flex-1 min-h-[52px] rounded-lg border border-gray-300 bg-white font-semibold text-gray-700">Edit</button>
                        <button type="button" disabled={saving} onClick={save} className="flex-[2] min-h-[52px] rounded-lg bg-green-700 text-white text-lg font-bold disabled:opacity-60">
                            {saving ? 'Saving…' : `Save all ${formatRupees(total)}`}
                        </button>
                    </div>
                </>
            )}

            {sheetRow && (
                <BulkItemsSheet customerName={sheetRow.customer.name} products={products} items={sheetRow.items} note={sheetRow.note} amount={sheetRow.amount}
                    onItems={items => update(sheetRow.id, { items })}
                    onNote={note => update(sheetRow.id, { note })}
                    onAmount={text => update(sheetRow.id, { amount: cleanAmount(text) })}
                    onClose={() => setSheetId(null)} />
            )}
        </div>
    );
};

export default BulkEntry;
