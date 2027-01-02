import { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/axios';
import { Plus, Wallet, ListPlus, Users, CalendarDays } from 'lucide-react';
import Notification from '../components/Notification';
import ConfirmationModal from '../components/ConfirmationModal';
import PageHeader from '../components/PageHeader';
import SalesCustomerList from '../components/customers/SalesCustomerList';
import SalesLedgerTable from '../components/ledger/SalesLedgerTable';
import SalesEntryModal from '../components/ledger/SalesEntryModal';
import { formatRupees } from '../utils/constants';
import { balanceTextClass, formatBalance } from '../utils/balance';
import { getIndiaDate } from '../utils/dateUtils';
import { useAuth } from '../context/AuthContext';
import { fetchAllPages } from '../utils/fetchAllPages';
import { readCreditLock } from '../utils/creditLock';
import { errorMessage } from '../utils/apiError';
import { ENTRY_TYPE_LABELS, toPayloadProducts, emptyEntryForm, formFromEntry, amountOwed, excessAmount, pickableProducts } from '../utils/ledgerEntry';

const LIST_FETCH_SIZE = 100; // the server's largest page; the whole list is read in pages of this size and shown in one scrolling list
const SEARCH_DEBOUNCE_MS = 300;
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
    const [form, setForm] = useState(emptyEntryForm);
    const [submitting, setSubmitting] = useState(false);
    const [editing, setEditing] = useState(null); // the own entry being edited, or null when adding
    const [deleting, setDeleting] = useState(null); // the own entry awaiting delete confirmation

    const readLocked = useCallback((date) => readCreditLock(date, shiftId), [shiftId]);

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
            if (mine === latestFetch.current) setNotification({ type: 'error', message: errorMessage(err, 'Failed to load customers. Please refresh.') });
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
            if (mine === latestLedgerFetch.current) setNotification({ type: 'error', message: errorMessage(err, 'Failed to load ledger. Please refresh.') });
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

    const openEntry = (type) => { if (creditLocked) return; setForm(emptyEntryForm()); setEditing(null); setEntryType(type); };
    const openEdit = (e) => {
        setForm(formFromEntry(e));
        setEditing(e);
        setEntryType(e.type);
    };
    const closeEntry = () => { setEntryType(null); setEditing(null); setDateLocked(false); setForm(emptyEntryForm()); };

    const balance = ledger?.balance ?? 0;
    const owed = amountOwed(balance, entryType === 'PAYMENT' ? editing : null);
    // Anything typed above what is owed is kept as an advance: shown to the salesperson and sent as allow_excess.
    const excess = entryType === 'PAYMENT' ? excessAmount(form.amount, owed, editing) : 0;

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
            setNotification({ type: 'error', message: errorMessage(err, 'Failed to save entry. Please try again.') });
        } finally {
            setSubmitting(false);
        }
    };

    const handleDelete = async (entry) => {
        try {
            await api.delete(`/api/sales-credit/customers/${selected.id}/entries/${entry.id}`);
            setNotification({ type: 'success', message: 'Entry deleted' });
        } catch (err) {
            setNotification({ type: 'error', message: errorMessage(err, 'Failed to delete entry. Please try again.') });
        }
        fetchLedger(); // also refreshes which entries are still editable
        fetchCustomers(search.trim());
    };

    const pickerProducts = pickableProducts(products, editing).map(p => ({ id: p.id, name: p.name, unit: p.unit }));

    return (
        <div className="space-y-4">
            <PageHeader title="Customer Credit" subtitle="Pick a customer to record a payment or credit. You can edit or delete your own entries of today until you finalize your shift.">
                <div className="flex gap-3">
                    <Link to="/sales-credit/daily-summary"
                        className="flex-1 sm:flex-none flex items-center justify-center whitespace-nowrap text-sm sm:text-base px-4 py-2 bg-white text-blue-700 border border-blue-200 rounded-lg hover:bg-blue-50">
                        <CalendarDays className="w-4 h-4 sm:w-5 sm:h-5 mr-2" /> Daily Summary
                    </Link>
                    <Link to="/sales-credit/bulk"
                        className="flex-1 sm:flex-none flex items-center justify-center whitespace-nowrap text-sm sm:text-base px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700">
                        <ListPlus className="w-4 h-4 sm:w-5 sm:h-5 mr-2" /> Bulk Entry
                    </Link>
                </div>
            </PageHeader>

            {creditLocked && (
                <div role="status" className="bg-red-50 border border-red-200 text-red-700 px-4 py-2 rounded-lg text-sm font-medium">
                    Customer credit is locked for your shift today. Everything here is read-only: you can view customers and ledgers, but cannot record, edit or delete payments or credit — contact admin to unlock.
                </div>
            )}

            <div className="flex flex-row gap-2 sm:gap-4 items-start">
                <SalesCustomerList customers={customers} loading={listLoading} search={search} onSearch={setSearch}
                    selectedId={selected?.id} onSelect={openCustomer} collapsed={listCollapsed} onCollapse={setListCollapsed} />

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

                            <SalesLedgerTable ledger={ledger} loading={ledgerLoading} onEdit={openEdit} onDelete={setDeleting} />
                        </div>
                    )}
                </section>
            </div>

            {entryType && (
                <SalesEntryModal customerName={selected.name} entryType={entryType} editing={editing} form={form} setForm={setForm}
                    balance={balance} owed={owed} excess={excess} dateLocked={dateLocked} products={pickerProducts}
                    submitting={submitting} onSubmit={handleSubmit} onClose={closeEntry} />
            )}

            <ConfirmationModal
                isOpen={Boolean(deleting)}
                onClose={() => setDeleting(null)}
                onConfirm={() => handleDelete(deleting)}
                title="Delete Entry"
                message={deleting ? `Delete this ${ENTRY_TYPE_LABELS[deleting.type].toLowerCase()} of ${formatRupees(deleting.amount)}? This cannot be undone.` : ''}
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
