import { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/axios';
import { Plus, ListPlus, Trash2, RotateCcw, CalendarDays, Users } from 'lucide-react';
import Notification from '../components/Notification';
import ConfirmationModal from '../components/ConfirmationModal';
import CustomerLedgerPanel from '../components/CustomerLedgerPanel';
import ResetBalancesModal from '../components/ResetBalancesModal';
import PageHeader from '../components/PageHeader';
import BusyOverlay from '../components/BusyOverlay';
import AdminCustomerList from '../components/customers/AdminCustomerList';
import NewCustomerModal from '../components/customers/NewCustomerModal';
import { useCustomerReorder } from '../hooks/useCustomerReorder';
import { useAuth } from '../context/AuthContext';
import { formatRupees } from '../utils/constants';
import { errorMessage } from '../utils/apiError';

const FETCH_PAGE_SIZE = 100; // the server's largest page; the whole list is read in pages of this size and shown in one scrolling list
const SEARCH_DEBOUNCE_MS = 300;
// These chips filter on today's activity (`activity=`) instead of the balance (`status=`).
const ACTIVITY_FILTERS = ['credit_today', 'recovery_today'];
const Customers = () => {
    const isSuperAdmin = useAuth()?.user?.isSuperAdmin;
    const [resetOpen, setResetOpen] = useState(false);
    const [customers, setCustomers] = useState([]);
    const [totalOutstanding, setTotalOutstanding] = useState(0);
    const [pendingCount, setPendingCount] = useState(0);
    const [advanceCount, setAdvanceCount] = useState(0);
    const [totalAdvance, setTotalAdvance] = useState(0);
    const [status, setStatus] = useState(''); // a STATUS_FILTERS value
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');
    const [showInactive, setShowInactive] = useState(false);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [notification, setNotification] = useState(null);
    const [confirmation, setConfirmation] = useState({ isOpen: false });
    const [submitting, setSubmitting] = useState(false);
    const [selected, setSelected] = useState(null); // the customer open on the right
    const [listCollapsed, setListCollapsed] = useState(false); // desktop: shrink the list to a thin rail
    const [ledgerVersion, setLedgerVersion] = useState(0); // bumped to reload the open ledger after delete / restore

    // The list has no pages: every matching customer is read (in pages of 100, behind the scenes) and shown in one
    // scrolling list. Only the newest request may update the screen, so a slow older answer cannot overwrite it.
    const latestFetch = useRef(0);
    const fetchCustomers = useCallback(async () => {
        const mine = ++latestFetch.current;
        try {
            const params = { include_inactive: showInactive, limit: FETCH_PAGE_SIZE };
            if (ACTIVITY_FILTERS.includes(status)) params.activity = status;
            else if (status) params.status = status;
            if (debouncedSearch) params.search = debouncedSearch;
            const first = await api.get('/api/customers', { params: { ...params, page: 1 } });
            const rows = [...first.data.customers];
            const totalPages = first.data.pagination?.totalPages ?? 1;
            for (let pageNo = 2; pageNo <= totalPages; pageNo += 1) {
                const more = await api.get('/api/customers', { params: { ...params, page: pageNo } });
                rows.push(...more.data.customers);
            }
            if (mine !== latestFetch.current) return;
            setCustomers(rows);
            setTotalOutstanding(first.data.total_outstanding);
            setPendingCount(first.data.pending_count ?? 0);
            setAdvanceCount(first.data.advance_count ?? 0);
            setTotalAdvance(first.data.total_advance ?? 0);
        } catch (err) {
            if (mine !== latestFetch.current) return;
            setNotification({ type: 'error', message: errorMessage(err, 'Failed to load customers. Please refresh.') });
        } finally {
            if (mine === latestFetch.current) setLoading(false);
        }
    }, [showInactive, debouncedSearch, status]);

    useEffect(() => {
        fetchCustomers();
    }, [fetchCustomers]);

    // Search runs on the server so it covers every customer.
    useEffect(() => {
        const timer = setTimeout(() => setDebouncedSearch(searchTerm.trim()), SEARCH_DEBOUNCE_MS);
        return () => clearTimeout(timer);
    }, [searchTerm]);

    // Returns the server's message when the customer was not created, for the dialog to act on.
    const handleCreate = async (values) => {
        setSubmitting(true);
        try {
            await api.post('/api/customers', values);
            setIsModalOpen(false);
            setNotification({ type: 'success', message: 'Customer created successfully' });
            fetchCustomers();
        } catch (err) {
            const message = err.response?.data?.message;
            setNotification({ type: 'error', message: message || 'Failed to create customer' });
            return message;
        } finally {
            setSubmitting(false);
        }
        return null;
    };

    const runAction = async (request, successMessage, failMessage) => {
        setSubmitting(true);
        try {
            await request();
            setNotification({ type: 'success', message: successMessage });
            setLedgerVersion(v => v + 1);
            fetchCustomers();
        } catch (err) {
            setNotification({ type: 'error', message: errorMessage(err, failMessage) });
        } finally {
            setSubmitting(false);
        }
    };

    const handleDeleteClick = (customer) => {
        setConfirmation({
            isOpen: true,
            title: 'Delete Customer',
            message: `Delete "${customer.name}"? Their history is kept and you can restore them later. Customers with an unpaid balance cannot be deleted.`,
            action: () => runAction(() => api.delete(`/api/customers/${customer.id}`), 'Customer deleted', 'Failed to delete customer'),
            isDanger: true
        });
    };

    const handleRestore = (customer) =>
        runAction(() => api.patch(`/api/customers/${customer.id}/restore`), 'Customer restored', 'Failed to restore customer');

    // The row in the list is fresher than the copy captured when it was clicked (balance, deleted flag).
    const current = selected && (customers.find(c => c.id === selected.id) || selected);

    const reorder = useCustomerReorder({ setSubmitting, setNotification, setConfirmation, onSaved: fetchCustomers });
    const reorderMode = reorder.active;
    // While reordering the screen shows the WHOLE active list (not one page), so a customer can be moved anywhere.
    const rows = reorderMode ? reorder.list : customers;

    return (
        <div className="space-y-4">
            {submitting && (
                <BusyOverlay />
            )}

            <PageHeader title="Customer Credit" subtitle="Pick a customer to record a payment or credit">
                <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3">
                    <div className="sm:text-right sm:mr-2">
                        <p className="text-xs font-medium text-gray-500">Total outstanding (active customers)</p>
                        <p className="text-xl sm:text-2xl font-extrabold text-red-600">{formatRupees(totalOutstanding)}</p>
                        {totalAdvance > 0 && <p className="text-xs font-semibold text-purple-600">Advance held {formatRupees(totalAdvance)}</p>}
                    </div>
                    <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 sm:gap-3">
                        <Link
                            to="/customers/daily-summary"
                            className="flex-1 sm:flex-none flex items-center justify-center whitespace-nowrap text-sm sm:text-base px-3 sm:px-4 py-2 bg-white text-blue-700 border border-blue-200 rounded-lg hover:bg-blue-50 transition-colors"
                        >
                            <CalendarDays className="w-4 h-4 sm:w-5 sm:h-5 mr-1 sm:mr-2" />
                            Daily Summary
                        </Link>
                        <Link
                            to="/customers/daily-summary/salespersons"
                            className="flex-1 sm:flex-none flex items-center justify-center whitespace-nowrap text-sm sm:text-base px-3 sm:px-4 py-2 bg-white text-indigo-700 border border-indigo-200 rounded-lg hover:bg-indigo-50 transition-colors"
                        >
                            <Users className="w-4 h-4 sm:w-5 sm:h-5 mr-1 sm:mr-2" />
                            Aggregated Credit
                        </Link>
                        <Link
                            to="/customers/bulk"
                            className="flex-1 sm:flex-none flex items-center justify-center whitespace-nowrap text-sm sm:text-base px-3 sm:px-4 py-2 bg-white text-blue-700 border border-blue-200 rounded-lg hover:bg-blue-50 transition-colors"
                        >
                            <ListPlus className="w-4 h-4 sm:w-5 sm:h-5 mr-1 sm:mr-2" />
                            Bulk Entry
                        </Link>
                        <button
                            onClick={() => setIsModalOpen(true)}
                            disabled={reorderMode}
                            className="flex-1 sm:flex-none flex items-center justify-center whitespace-nowrap text-sm sm:text-base px-3 sm:px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            <Plus className="w-4 h-4 sm:w-5 sm:h-5 mr-1 sm:mr-2" />
                            Add Customer
                        </button>
                        {isSuperAdmin && (
                            <button
                                onClick={() => setResetOpen(true)}
                                disabled={reorderMode}
                                className="flex-1 sm:flex-none flex items-center justify-center whitespace-nowrap text-sm sm:text-base px-3 sm:px-4 py-2 bg-white text-red-700 border border-red-200 rounded-lg hover:bg-red-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                <RotateCcw className="w-4 h-4 sm:w-5 sm:h-5 mr-1 sm:mr-2" />
                                Reset Balances
                            </button>
                        )}
                    </div>
                </div>
            </PageHeader>

            <div className="flex flex-row gap-2 sm:gap-4 items-start">
                <AdminCustomerList customers={rows} loading={loading} search={searchTerm} onSearch={setSearchTerm}
                    status={status} onStatus={setStatus} showInactive={showInactive} onShowInactive={setShowInactive}
                    collapsed={listCollapsed} onCollapse={setListCollapsed} reorder={reorder} selectedId={current?.id}
                    onSelect={setSelected} pendingCount={pendingCount} advanceCount={advanceCount} />

                {/* Right: the open customer — balance, Record Payment / Add Credit and the ledger. */}
                <section aria-label="Customer ledger" className={`min-w-0 flex-1 ${reorderMode ? 'hidden' : ''}`} inert={reorderMode}>
                    {current ? (
                        <div className="space-y-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                {current.created_by_name && (
                                    <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-purple-100 text-purple-800 whitespace-nowrap">Created by {current.created_by_name}</span>
                                )}
                                <div className="ml-auto">
                                    {current.is_active ? (
                                        <button onClick={() => handleDeleteClick(current)} className="inline-flex items-center whitespace-nowrap text-sm text-red-600 hover:text-red-800" aria-label={`Delete ${current.name}`}>
                                            <Trash2 className="w-4 h-4 mr-1" /> Delete customer
                                        </button>
                                    ) : (
                                        <button onClick={() => handleRestore(current)} className="inline-flex items-center whitespace-nowrap text-sm text-green-600 hover:text-green-800" aria-label={`Restore ${current.name}`}>
                                            <RotateCcw className="w-4 h-4 mr-1" /> Restore customer
                                        </button>
                                    )}
                                </div>
                            </div>
                            <CustomerLedgerPanel key={`${current.id}-${ledgerVersion}`} customerId={current.id} onChanged={fetchCustomers} />
                        </div>
                    ) : (
                        <div className="bg-white rounded-xl shadow-sm border border-dashed border-gray-300 p-10 text-center text-gray-500">
                            <Users className="w-10 h-10 mx-auto mb-3 text-gray-300" />
                            <p className="font-semibold text-gray-700">Select a customer</p>
                            <p className="text-sm mt-1">Their balance, payments and credit will appear here.</p>
                        </div>
                    )}
                </section>
            </div>

            {isModalOpen && (
                <NewCustomerModal submitting={submitting} onSubmit={handleCreate} onClose={() => setIsModalOpen(false)} />
            )}

            {notification && (
                <Notification type={notification.type} message={notification.message} onClose={() => setNotification(null)} />
            )}

            {resetOpen && (
                <ResetBalancesModal
                    onClose={() => setResetOpen(false)}
                    onDone={({ entries_deleted: count }) => {
                        setResetOpen(false);
                        setNotification({ type: 'success', message: `Balances reset: ${count} ${count === 1 ? 'entry' : 'entries'} deleted` });
                        setLedgerVersion((v) => v + 1);
                        fetchCustomers();
                    }}
                />
            )}

            <ConfirmationModal
                isOpen={confirmation.isOpen}
                onClose={() => setConfirmation({ ...confirmation, isOpen: false })}
                onConfirm={confirmation.action}
                title={confirmation.title}
                message={confirmation.message}
                isDanger={confirmation.isDanger}
                confirmText={confirmation.confirmText || 'Delete'}
            />
        </div>
    );
};

export default Customers;
