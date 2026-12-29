import { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/axios';
import { Plus, Search, ListPlus, Trash2, RotateCcw, CalendarDays, ChevronsLeft, ChevronsRight, Users, GripVertical, ChevronUp, ChevronDown, ChevronsUp } from 'lucide-react';
import { DndContext, closestCenter, PointerSensor, KeyboardSensor, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy, sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import Notification from '../components/Notification';
import InlineLoader from '../components/InlineLoader';
import ConfirmationModal from '../components/ConfirmationModal';
import CustomerLedgerPanel from '../components/CustomerLedgerPanel';
import ResetBalancesModal from '../components/ResetBalancesModal';
import { useAuth } from '../context/AuthContext';
import { formatRupees } from '../utils/constants';
import { balanceTextClass, balanceAvatarClass, formatBalance } from '../utils/balance';

const FETCH_PAGE_SIZE = 100; // the server's largest page; the whole list is read in pages of this size and shown in one scrolling list
const SEARCH_DEBOUNCE_MS = 300;
const STATUS_FILTERS = [
    { value: '', label: 'All' },
    { value: 'pending', label: 'Pending' },
    { value: 'cleared', label: 'Cleared' },
    { value: 'advance', label: 'Advance' },
    { value: 'credit_today', label: "Today's Credit" },
    { value: 'recovery_today', label: "Today's Recovery" },
];
// These chips filter on today's activity (`activity=`) instead of the balance (`status=`).
const ACTIVITY_FILTERS = ['credit_today', 'recovery_today'];
const EMPTY_FORM = { name: '', mobile: '' };
// Same normalisation the server applies, so "ravi   kumar" and "Ravi Kumar" are the same name.
const normalizeName = (value) => value.trim().replace(/\s+/g, ' ').toLowerCase();
// Browser-side hint only (optional +, digits, spaces, dashes); the server checks the real 10–15 digit rule.
const MOBILE_PATTERN = '\\s*\\+?[0-9][0-9 \\-]{8,18}[0-9]\\s*'; // surrounding spaces are fine — they are trimmed before sending

// One list row. Only while the admin is in reorder mode does it show a grip handle (drag) and move buttons
// (up / down / to top — the reliable way on a phone or for a long list); the row itself still opens the
// customer the rest of the time.
const SortableCustomerItem = ({ customer, reorder, position, total, onMove, children }) => {
    const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: customer.id, disabled: !reorder });
    const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 };
    const moveBtn = 'p-1.5 rounded border border-gray-300 text-gray-600 hover:bg-gray-100 disabled:opacity-30 disabled:hover:bg-transparent';
    if (!reorder) {
        return <li ref={setNodeRef} style={style} className="flex items-stretch bg-white"><div className="min-w-0 flex-1">{children}</div></li>;
    }
    // Reorder mode: a plain row per customer — grip handle, name / mobile / balance, then "No. N" and the move buttons on the right.
    return (
        <li ref={setNodeRef} style={style} className={`flex items-stretch bg-white ${isDragging ? 'ring-2 ring-blue-500 relative z-10' : ''}`}>
            <button
                type="button"
                {...attributes}
                {...listeners}
                aria-label={`Reorder ${customer.name}`}
                title="Drag to reorder"
                className="shrink-0 px-2 flex items-center cursor-grab active:cursor-grabbing text-gray-400 hover:text-gray-600 hover:bg-gray-100"
                style={{ touchAction: 'none' }}
            >
                <GripVertical className="w-5 h-5" />
            </button>
            <div className="min-w-0 flex-1">{children}</div>
            <div className="shrink-0 flex items-center gap-1 pr-2">
                <span className="text-xs font-bold text-gray-600 w-12 text-right pr-1">No. {position}</span>
                <button type="button" className={moveBtn} disabled={position === 1} onClick={() => onMove(customer.id, 'top')} aria-label={`Move ${customer.name} to top`} title="Move to top"><ChevronsUp className="w-5 h-5" /></button>
                <button type="button" className={moveBtn} disabled={position === 1} onClick={() => onMove(customer.id, 'up')} aria-label={`Move ${customer.name} up`} title="Move up"><ChevronUp className="w-5 h-5" /></button>
                <button type="button" className={moveBtn} disabled={position === total} onClick={() => onMove(customer.id, 'down')} aria-label={`Move ${customer.name} down`} title="Move down"><ChevronDown className="w-5 h-5" /></button>
            </div>
        </li>
    );
};

const Customers = () => {
    const isSuperAdmin = useAuth()?.user?.isSuperAdmin;
    const [resetOpen, setResetOpen] = useState(false);
    const [customers, setCustomers] = useState([]);
    const [totalOutstanding, setTotalOutstanding] = useState(0);
    const [pendingCount, setPendingCount] = useState(0);
    const [advanceCount, setAdvanceCount] = useState(0);
    const [totalAdvance, setTotalAdvance] = useState(0);
    const [takenNames, setTakenNames] = useState([]); // normalised names known to belong to an active customer
    const [status, setStatus] = useState(''); // a STATUS_FILTERS value
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');
    const [showInactive, setShowInactive] = useState(false);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [formData, setFormData] = useState(EMPTY_FORM);
    const [notification, setNotification] = useState(null);
    const [confirmation, setConfirmation] = useState({ isOpen: false });
    const [submitting, setSubmitting] = useState(false);
    const [selected, setSelected] = useState(null); // the customer open on the right
    // Reordering is a deliberate mode: the admin confirms to start, drags (nothing is sent), then confirms to save.
    const [reorderMode, setReorderMode] = useState(false);
    const [orderBackup, setOrderBackup] = useState([]); // the whole list as it was when reordering started
    const [reorderList, setReorderList] = useState([]); // the whole active list being arranged (every page, no filters)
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
            setNotification({ type: 'error', message: err.response?.data?.message || 'Failed to load customers. Please refresh.' });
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

    // While the Add Customer form is open, ask the server (debounced) whether an active customer already has the typed name.
    // The server still enforces it on save; this just tells the person before they press Save.
    useEffect(() => {
        const wanted = normalizeName(formData.name);
        if (!isModalOpen || !wanted) return undefined;
        let stale = false;
        const timer = setTimeout(async () => {
            try {
                const res = await api.get('/api/customers', { params: { search: formData.name.trim().replace(/\s+/g, ' '), include_inactive: false, limit: 100 } });
                if (!stale && (res.data.customers || []).some(c => c.is_active && normalizeName(c.name) === wanted)) {
                    setTakenNames(names => (names.includes(wanted) ? names : [...names, wanted]));
                }
            } catch {
                // A failed check must not block adding a customer: the server validates again on save.
            }
        }, SEARCH_DEBOUNCE_MS);
        return () => { stale = true; clearTimeout(timer); };
    }, [isModalOpen, formData.name]);

    const nameTaken = isModalOpen && takenNames.includes(normalizeName(formData.name));

    const handleCreate = async (e) => {
        e.preventDefault();
        if (nameTaken) return;
        setSubmitting(true);
        try {
            await api.post('/api/customers', { name: formData.name.trim(), mobile: formData.mobile.trim() });
            setIsModalOpen(false);
            setFormData(EMPTY_FORM);
            setNotification({ type: 'success', message: 'Customer created successfully' });
            fetchCustomers();
        } catch (err) {
            const message = err.response?.data?.message;
            if (/already exists/i.test(message || '')) setTakenNames(names => [...names, normalizeName(formData.name)]);
            setNotification({ type: 'error', message: message || 'Failed to create customer' });
        } finally {
            setSubmitting(false);
        }
    };

    const runAction = async (request, successMessage, failMessage) => {
        setSubmitting(true);
        try {
            await request();
            setNotification({ type: 'success', message: successMessage });
            setLedgerVersion(v => v + 1);
            fetchCustomers();
        } catch (err) {
            setNotification({ type: 'error', message: err.response?.data?.message || failMessage });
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

    const openCustomer = (customer) => {
        setSelected(customer);
    };

    // The row in the list is fresher than the copy captured when it was clicked (balance, deleted flag).
    const current = selected && (customers.find(c => c.id === selected.id) || selected);

    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
        useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
    );

    const orderChanged = reorderMode && reorderList.map(c => c.id).join() !== orderBackup.map(c => c.id).join();
    // While reordering the screen shows the WHOLE active list (not one page), so a customer can be moved anywhere.
    const rows = reorderMode ? reorderList : customers;

    // Reads every page of the active list in the server's saved order, ignoring search / filters.
    const loadWholeList = async () => {
        const all = [];
        let pageNo = 1;
        let totalPages = 1;
        do {
            const res = await api.get('/api/customers', { params: { include_inactive: false, page: pageNo, limit: FETCH_PAGE_SIZE } });
            all.push(...res.data.customers);
            totalPages = res.data.pagination?.totalPages ?? 1;
            pageNo += 1;
        } while (pageNo <= totalPages);
        return all;
    };

    const beginReorder = async () => {
        setSubmitting(true);
        try {
            const all = await loadWholeList();
            setOrderBackup(all);
            setReorderList(all);
            setReorderMode(true);
        } catch (err) {
            setNotification({ type: 'error', message: err.response?.data?.message || 'Could not load all customers to reorder. Please try again.' });
        } finally {
            setSubmitting(false);
        }
    };

    const startReorder = () => {
        setConfirmation({
            isOpen: true,
            title: 'Reorder customers',
            message: 'You can now arrange all customers and the order everyone sees will change. Nothing is saved until you press "Save order" and confirm.',
            confirmText: 'Start reordering',
            action: beginReorder
        });
    };

    // While reordering a drag / move only rearranges the list on screen; nothing is sent to the server.
    const handleDragEnd = ({ active, over }) => {
        if (!reorderMode || !over || active.id === over.id) return;
        const from = reorderList.findIndex(c => c.id === active.id);
        const to = reorderList.findIndex(c => c.id === over.id);
        if (from === -1 || to === -1) return;
        setReorderList(arrayMove(reorderList, from, to));
    };

    const moveCustomer = (id, where) => {
        const from = reorderList.findIndex(c => c.id === id);
        if (from === -1) return;
        const to = where === 'top' ? 0 : where === 'up' ? from - 1 : from + 1;
        if (to < 0 || to >= reorderList.length) return;
        setReorderList(arrayMove(reorderList, from, to));
    };

    const cancelReorder = () => {
        setReorderList([]);
        setOrderBackup([]);
        setReorderMode(false);
        setNotification({ type: 'info', message: 'Reordering cancelled. The order was not changed.' });
    };

    const saveOrder = () => {
        if (!orderChanged) {
            setReorderMode(false);
            setNotification({ type: 'info', message: 'The order was not changed.' });
            return;
        }
        setConfirmation({
            isOpen: true,
            title: 'Save new order',
            message: 'Save this order? Everyone, including salespersons, will see customers in this order.',
            confirmText: 'Save order',
            action: async () => {
                setSubmitting(true);
                try {
                    await api.patch('/api/customers/reorder', { customerIds: reorderList.map(c => c.id) });
                    setReorderMode(false);
                    setReorderList([]);
                    setOrderBackup([]);
                    setNotification({ type: 'success', message: 'Customer order saved' });
                    fetchCustomers();
                } catch (err) {
                    // Stay in reorder mode with the draft intact so it can be saved again.
                    setNotification({ type: 'error', message: err.response?.data?.message || 'Failed to save the new order. Please try again.' });
                } finally {
                    setSubmitting(false);
                }
            }
        });
    };

    const changeStatus = (value) => setStatus(value);

    return (
        <div className="space-y-4">
            {submitting && (
                <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-sm">
                    <div className="bg-white rounded-2xl shadow-2xl px-10 py-8 flex flex-col items-center gap-4">
                        <span className="text-5xl animate-bounce">🥛</span>
                        <p className="text-blue-700 font-semibold text-base">Processing…</p>
                    </div>
                </div>
            )}

            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-3 sm:p-4 md:p-6 flex flex-col sm:flex-row sm:flex-wrap gap-2 sm:gap-4 sm:justify-between sm:items-center">
                <div>
                    <h2 className="text-xl sm:text-2xl md:text-3xl font-extrabold text-gray-900 tracking-tight">Customer Credit</h2>
                    <p className="hidden sm:block text-sm text-gray-500 mt-1">Pick a customer to record a payment or credit</p>
                </div>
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
                            onClick={() => { setFormData(EMPTY_FORM); setTakenNames([]); setIsModalOpen(true); }}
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
            </div>

            <div className="flex flex-row gap-2 sm:gap-4 items-start">
                {/* Left: customer list. Same side-by-side layout on every screen size; compact on phones. */}
                <aside
                    aria-label="Customers"
                    className={`${reorderMode ? 'w-full' : listCollapsed ? 'w-12 sm:w-14' : 'w-[44%] sm:w-72 xl:w-96'} shrink-0 lg:sticky lg:top-4`}
                >
                    {listCollapsed && (
                        <button
                            type="button"
                            onClick={() => setListCollapsed(false)}
                            title="Expand customer list"
                            aria-label="Expand customer list"
                            className="flex w-12 sm:w-14 min-h-[12rem] py-4 flex-col items-center justify-center gap-3 bg-slate-700 rounded-xl shadow-sm text-white hover:bg-slate-800"
                        >
                            <ChevronsRight className="w-6 h-6" /><span className="text-[11px] font-semibold tracking-wide [writing-mode:vertical-rl]">Customers</span>
                        </button>
                    )}
                    <div className={`${listCollapsed ? 'hidden' : 'flex'} bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden flex-col`}>
                        <div className="p-2 sm:p-3 space-y-2 sm:space-y-3 border-b border-gray-200">
                            <div className="flex items-center gap-1 sm:gap-2">
                                <div className="relative flex-1 min-w-0">
                                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                                        <Search className="h-5 w-5 text-gray-400" />
                                    </div>
                                    <input
                                        type="text"
                                        placeholder="Search by name or mobile..."
                                        aria-label="Search customers"
                                        value={searchTerm}
                                        disabled={reorderMode}
                                        onChange={(e) => setSearchTerm(e.target.value)}
                                        className="block w-full pl-9 sm:pl-10 pr-2 sm:pr-3 py-2 text-sm sm:text-base border border-gray-300 rounded-lg focus:ring-blue-500 focus:border-blue-500"
                                    />
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setListCollapsed(true)}
                                    disabled={reorderMode}
                                    title="Collapse customer list"
                                    aria-label="Collapse customer list"
                                    className="shrink-0 inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-slate-700 text-white shadow-sm hover:bg-slate-800 disabled:opacity-50"
                                >
                                    <ChevronsLeft className="w-5 h-5" /><span className="text-sm font-semibold">Hide</span>
                                </button>
                            </div>
                            <div className={`flex flex-wrap gap-1 sm:gap-2 ${reorderMode ? 'opacity-50' : ''}`} role="group" aria-label="Filter by balance" inert={reorderMode}>
                                {STATUS_FILTERS.map(f => (
                                    <button
                                        key={f.value}
                                        type="button"
                                        aria-pressed={status === f.value}
                                        onClick={() => changeStatus(f.value)}
                                        className={`flex-1 px-2 sm:px-3 py-1.5 text-xs sm:text-sm font-semibold rounded-lg ${status === f.value ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
                                    >
                                        {f.label}
                                    </button>
                                ))}
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <label className={`flex items-center text-xs sm:text-sm text-gray-700 select-none ${reorderMode ? 'opacity-50' : ''}`}>
                                    <input
                                        type="checkbox"
                                        checked={showInactive}
                                        disabled={reorderMode}
                                        onChange={(e) => setShowInactive(e.target.checked)}
                                        className="h-4 w-4 mr-2 text-blue-600 border-gray-300 rounded"
                                    />
                                    Show deleted customers
                                </label>
                                {!reorderMode && (
                                    <button
                                        type="button"
                                        onClick={startReorder}
                                        disabled={loading || customers.length < 2}
                                        className="w-full inline-flex items-center justify-center px-3 py-2 text-sm font-semibold rounded-lg bg-indigo-600 text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
                                    >
                                        <GripVertical className="w-4 h-4 mr-1" aria-hidden="true" /> Reorder customers
                                    </button>
                                )}
                            </div>
                            {reorderMode && (
                                <div className="p-2 sm:p-3 rounded-lg border border-blue-200 bg-blue-50 space-y-2" role="status">
                                    <p className="text-xs sm:text-sm font-medium text-blue-900">Reordering all {reorderList.length} customers — drag by the handle, or use the arrows to move one up, down or to the top. Nothing is saved yet.</p>
                                    <div className="flex gap-2">
                                        <button type="button" onClick={cancelReorder}
                                            className="flex-1 px-3 py-1.5 text-xs sm:text-sm font-semibold rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50">
                                            Cancel
                                        </button>
                                        <button type="button" onClick={saveOrder}
                                            className="flex-1 px-3 py-1.5 text-xs sm:text-sm font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700">
                                            Save order
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>

                        <ul className={reorderMode ? 'divide-y divide-gray-200 overflow-y-auto overscroll-contain min-h-[18rem] max-h-[80vh]' : 'divide-y divide-gray-100 overflow-y-auto overscroll-contain min-h-[18rem] max-h-[70vh]'} aria-label="Customer list">
                            {loading && (
                                <li className="col-span-full"><InlineLoader message="Loading customers…" /></li>
                            )}
                            {!loading && rows.length === 0 && (
                                <li className="col-span-full px-6 py-8 text-center text-gray-500">No customers found</li>
                            )}
                            {rows.length > 0 && (
                            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                            <SortableContext items={rows.map(c => c.id)} strategy={verticalListSortingStrategy}>
                            {rows.map((c, index) => {
                                const isOpen = current?.id === c.id;
                                return (
                                    <SortableCustomerItem key={c.id} customer={c} reorder={reorderMode} position={index + 1} total={rows.length} onMove={moveCustomer}>
                                        <button
                                            type="button"
                                            onClick={() => openCustomer(c)}
                                            disabled={reorderMode}
                                            aria-current={isOpen ? 'true' : undefined}
                                            className={`w-full flex flex-col items-start ${reorderMode ? 'gap-0.5 px-2 py-2.5' : 'sm:flex-row sm:items-center gap-1 sm:gap-3 px-2 sm:px-4 py-2 sm:py-3'} text-left border-l-4 ${isOpen ? 'bg-blue-50 border-blue-600' : 'border-transparent hover:bg-gray-50'} ${c.is_active ? '' : 'text-gray-400'}`}
                                        >
                                            <span aria-hidden="true" className={`shrink-0 w-9 h-9 rounded-full ${reorderMode ? 'hidden' : 'hidden sm:flex'} items-center justify-center text-xs font-bold ${balanceAvatarClass(c.balance)}`}>
                                                {c.name.trim().slice(0, 2).toUpperCase()}
                                            </span>
                                            <span className={`min-w-0 w-full ${reorderMode ? '' : 'sm:w-auto sm:flex-1'}`}>
                                                <span className="block font-semibold text-gray-900 truncate">
                                                    {c.name}
                                                    {!c.is_active && <span className="ml-2 px-2 text-xs font-semibold rounded-full bg-red-100 text-red-800">Deleted</span>}
                                                </span>
                                                <span className="block text-xs sm:text-sm text-gray-500 truncate">{c.mobile || '—'}</span>
                                            </span>
                                            <span className={`shrink-0 ${reorderMode ? '' : 'sm:text-right'}`}>
                                                <span className={`block text-sm font-bold ${balanceTextClass(c.balance)}`}>
                                                    {formatBalance(c.balance)}
                                                </span>
                                                {c.today_amount !== undefined && (
                                                    <span className={`block text-xs font-semibold ${status === 'credit_today' ? 'text-red-600' : 'text-green-600'}`}>
                                                        {status === 'credit_today' ? 'Credit' : 'Paid'} today {formatRupees(c.today_amount)}
                                                    </span>
                                                )}
                                            </span>
                                        </button>
                                    </SortableCustomerItem>
                                );
                            })}
                            </SortableContext>
                            </DndContext>
                            )}
                        </ul>

                        <div className="px-2 sm:px-4 py-2 text-xs text-gray-500 bg-gray-50 border-t border-gray-200">
                            {rows.length} customers · {pendingCount} pending · {advanceCount} advance
                        </div>
                    </div>
                </aside>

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
                <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
                    <div className="bg-white rounded-lg p-6 md:p-8 max-w-md w-full">
                        <h3 className="text-lg font-bold mb-4">Add New Customer</h3>
                        <form onSubmit={handleCreate} className="space-y-4">
                            <div>
                                <label className="block text-sm font-medium text-gray-700">Name</label>
                                <input
                                    type="text"
                                    value={formData.name}
                                    onChange={e => setFormData({ ...formData, name: e.target.value })}
                                    className={`mt-1 block w-full border rounded-md shadow-sm p-2 ${nameTaken ? 'border-red-500' : 'border-gray-300'}`}
                                    maxLength={255}
                                    aria-invalid={nameTaken || undefined}
                                    required
                                />
                                {/* Fixed-height slot: the warning appears ~0.5 s after typing, and if it pushed the buttons down
                                    while a finger was already on Cancel/Save on a phone, the tap would miss. */}
                                <div className="min-h-[3rem]">
                                    {nameTaken && (
                                        <p role="alert" className="mt-1 text-sm text-red-600">
                                            A customer named “{formData.name.trim().replace(/\s+/g, ' ')}” already exists. Open them from the list instead.
                                        </p>
                                    )}
                                </div>
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-700">Mobile</label>
                                <input
                                    type="tel"
                                    inputMode="tel"
                                    value={formData.mobile}
                                    onChange={e => setFormData({ ...formData, mobile: e.target.value })}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2"
                                    maxLength={20}
                                    pattern={MOBILE_PATTERN}
                                    title="Enter a valid mobile number (10–15 digits)"
                                    required
                                />
                            </div>
                            <div className="flex justify-end space-x-3 mt-6">
                                <button type="button" onClick={() => setIsModalOpen(false)} className="px-4 py-2 border border-gray-300 rounded-md text-gray-700 hover:bg-gray-50">
                                    Cancel
                                </button>
                                <button type="submit" disabled={submitting || nameTaken} className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50">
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

            {resetOpen && (
                <ResetBalancesModal
                    onClose={() => setResetOpen(false)}
                    onError={(message) => setNotification({ type: 'error', message })}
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
