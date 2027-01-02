import { useState, useEffect, useCallback, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Search } from 'lucide-react';
import api from '../api/axios';
import Notification from '../components/Notification';
import ConfirmationModal from '../components/ConfirmationModal';
import BulkItemsSheet from '../components/BulkItemsSheet';
import { formatRupees } from '../utils/constants';
import { getIndiaDate, formatShortDate } from '../utils/dateUtils';
import { fetchAllPages } from '../utils/fetchAllPages';
import { readCreditLock } from '../utils/creditLock';
import { useAuth } from '../context/AuthContext';
import { errorMessage } from '../utils/apiError';
import BulkReview from '../components/bulk/BulkReview';
import BulkRow from '../components/bulk/BulkRow';
import CustomerSearch from '../components/bulk/CustomerSearch';
import BulkSaved from '../components/bulk/BulkSaved';
import { paise, viewRows, toBulkEntry, cleanAmount } from '../utils/bulkEntry';

const MAX_CUSTOMERS = 50; // the server's limit per save
const LIST_FETCH_SIZE = 100;
const CREDIT = 'CREDIT_GIVEN';
const PAYMENT = 'PAYMENT';

const emptyRow = (customer) => ({ customer, amount: '', items: [], note: '' });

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
    const [query, setQuery] = useState('');
    const search = useRef(null);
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
            setNotification({ type: 'error', message: errorMessage(err, 'Failed to load customers. Please refresh.') });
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
    // The list closes with the name gone, and the box keeps the keyboard for the next one.
    const add = (customer) => {
        setRows(prev => [...prev, emptyRow(customer)]);
        setQuery('');
        search.current?.focus();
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
            setRows(prev => prev.map(r => emptyRow(r.customer)));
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

    const view = viewRows(rows, recovery);
    const missing = view.filter(r => r.value <= 0).length;
    const total = view.reduce((sum, r) => sum + paise(r.value), 0) / 100;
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
        const entries = view.map(r => toBulkEntry(r, recovery));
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
                <BulkSaved title={`${view.length} ${noun(view.length)} saved`} total={total} home={home} onMore={enterMore} />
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

                    <CustomerSearch inputRef={search} query={query} onQuery={setQuery} full={full} maxCustomers={MAX_CUSTOMERS}
                        loading={customers === null} found={found} onAdd={add} />

                    {view.length > 0 && missing > 0 && (
                        <p className="text-sm font-semibold text-red-700">{missing} without an amount. Enter it or remove the customer.</p>
                    )}

                    <ul aria-label="Added customers" className="bg-white rounded-xl border border-gray-200 shadow-sm divide-y divide-gray-200">
                        {view.length === 0 && <li className="p-8 text-center text-gray-500">Search above and tap a customer to add them.</li>}
                        {view.map(r => (
                            <BulkRow key={r.id} row={r} recovery={recovery} failureMessage={failure?.customerId === r.id ? failure.message : null}
                                summary={r.items.map(itemText).filter(Boolean)} onOpenItems={() => setSheetId(r.id)}
                                onChange={changes => update(r.id, changes)} onRemove={() => drop(r.id)} onKeyDown={nextAmount} />
                        ))}
                    </ul>

                    {/* Fixed, not sticky: the app frame's <main> is a scroll container, so sticky would leave this at the end of the list. */}
                    <div className="fixed bottom-0 left-0 right-0 lg:left-64 z-30 px-3 pb-3">
                    <div className="max-w-3xl mx-auto flex items-center justify-between gap-3 bg-white border border-gray-200 rounded-xl shadow-lg p-3">
                        <div className="min-w-0">
                            <p className="text-xl font-extrabold text-gray-900" data-testid="bulk-total">{formatRupees(total)}</p>
                            <p className="text-sm text-gray-600">{view.length} {view.length === 1 ? 'customer' : 'customers'}</p>
                        </div>
                        <button type="button" disabled={blocked} onClick={() => { setStep('review'); }}
                            className="min-h-[52px] px-7 rounded-lg bg-blue-600 text-white text-lg font-bold disabled:bg-gray-200 disabled:text-gray-500">Review</button>
                    </div>
                    </div>
                </>
            )}

            {step === 'review' && (
                <BulkReview view={view} recovery={recovery} total={total} itemText={itemText} saving={saving}
                    onEdit={() => setStep('entry')} onSave={save} />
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
