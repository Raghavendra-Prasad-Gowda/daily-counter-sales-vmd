import { useState, useEffect, useCallback, useRef } from 'react';
import api from '../api/axios';
import { Plus, Wallet } from 'lucide-react';
import Notification from './Notification';
import ConfirmationModal from './ConfirmationModal';
import LedgerFilters from './LedgerFilters';
import BusyOverlay from './BusyOverlay';
import LedgerTable from './ledger/LedgerTable';
import LedgerEntryModal from './ledger/LedgerEntryModal';
import { EMPTY_FILTERS, filtersToParams, countActiveFilters } from '../utils/ledgerFilters';
import { formatRupees } from '../utils/constants';
import { balanceTextClass } from '../utils/balance';
import { fetchAllPages } from '../utils/fetchAllPages';
import { errorMessage } from '../utils/apiError';
import { ENTRY_TYPE_LABELS, toPayloadProducts, emptyEntryForm, formFromEntry, amountOwed, excessAmount, pickableProducts } from '../utils/ledgerEntry';

const LEDGER_FETCH_SIZE = 100; // the server's largest page; the whole ledger is read in pages of this size and shown in one scrolling table
const FILTER_DEBOUNCE_MS = 300;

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
            setNotification({ type: 'error', message: errorMessage(err, 'Failed to load ledger. Please refresh.') });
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
        setForm(emptyEntryForm());
        setEntryType(type);
    };

    const openEditModal = (entry) => {
        setEditing(entry);
        setForm(formFromEntry(entry));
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
                setNotification({ type: 'success', message: `${editing.type === 'PAYMENT' ? 'Payment' : editing.type === 'OPENING' ? 'Opening Balance' : 'Credit'} updated` });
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
            setNotification({ type: 'error', message: errorMessage(err, 'Failed to save entry. Please try again.') });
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
            setNotification({ type: 'error', message: errorMessage(err, 'Failed to delete entry.') });
        } finally {
            setSubmitting(false);
        }
    };

    const handleDeleteClick = (entry) => {
        const goesUp = entry.type === 'PAYMENT'; // a payment lowered what was owed; the others raised it
        setConfirmation({
            isOpen: true,
            title: 'Delete Entry',
            message: `Delete this ${ENTRY_TYPE_LABELS[entry.type].toLowerCase()} of ${formatRupees(entry.amount)}? The balance owed will go ${goesUp ? 'up' : 'down'} by ${formatRupees(entry.amount)}. This cannot be undone, but it is recorded in the audit log.`,
            action: () => deleteEntry(entry),
            isDanger: true
        });
    };

    const fullPayment = entryType === 'PAYMENT' ? amountOwed(balance, editing) : undefined;
    // Anything above that is excess: it is saved as an advance automatically (the form just says so).
    const excess = entryType === 'PAYMENT' ? excessAmount(form.amount, fullPayment, editing) : 0;

    const canAdd = customer?.is_active;

    return (
        <div className="space-y-6">
            {submitting && (
                <BusyOverlay />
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

            <LedgerTable entries={entries} loading={loading} filtered={countActiveFilters(appliedFilters) > 0}
                canEdit={canAdd} onEdit={openEditModal} onDelete={handleDeleteClick} />

            {entryType && (
                <LedgerEntryModal entryType={entryType} editing={editing} form={form} setForm={setForm} balance={balance}
                    fullPayment={fullPayment} excess={excess} products={pickableProducts(products, editing)}
                    submitting={submitting} onSubmit={handleSubmit} onClose={closeEntryModal} />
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
