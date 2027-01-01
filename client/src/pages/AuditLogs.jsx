import { useState, useEffect, useCallback } from 'react';
import { Fragment } from 'react';
import api from '../api/axios';
import { useLatestRequest } from '../utils/useLatestRequest';
import { getIndiaDate } from '../utils/dateUtils';
import Notification from '../components/Notification';
import { ShieldCheck, ChevronDown, ChevronUp, Search, RefreshCw } from 'lucide-react';

// ─── Action badge config ──────────────────────────────────────────────────────
const ACTION_META = {
    LOGIN:              { label: 'Login',              color: 'bg-blue-100 text-blue-700' },
    FAILED_LOGIN:       { label: 'Failed Login',       color: 'bg-red-100 text-red-700' },
    LOGOUT:             { label: 'Logout',             color: 'bg-gray-100 text-gray-600' },
    USER_REGISTERED:    { label: 'User Registered',    color: 'bg-green-100 text-green-700' },
    USER_UPDATED:       { label: 'User Updated',       color: 'bg-yellow-100 text-yellow-700' },
    USER_DELETED:       { label: 'User Deleted',       color: 'bg-red-100 text-red-700' },
    PASSWORD_RESET:     { label: 'Password Reset',     color: 'bg-purple-100 text-purple-700' },
    PROFILE_UPDATED:    { label: 'Profile Updated',    color: 'bg-yellow-100 text-yellow-700' },
    PASSWORD_CHANGED:   { label: 'Password Changed',   color: 'bg-purple-100 text-purple-700' },
    SETTINGS_UPDATED:   { label: 'Settings Updated',   color: 'bg-yellow-100 text-yellow-700' },
    MFA_ENABLED:        { label: 'MFA Enabled',        color: 'bg-green-100 text-green-700' },
    MFA_DISABLED:       { label: 'MFA Disabled',       color: 'bg-red-100 text-red-700' },
    MFA_FAILED:         { label: 'MFA Failed',         color: 'bg-red-100 text-red-700' },
    MFA_REQUIRED_SET:   { label: 'MFA Required',       color: 'bg-purple-100 text-purple-700' },
    MFA_REQUIRED_UNSET: { label: 'MFA No Longer Required', color: 'bg-orange-100 text-orange-700' },
    PRODUCT_CREATED:    { label: 'Product Created',    color: 'bg-green-100 text-green-700' },
    PRODUCT_UPDATED:    { label: 'Product Updated',    color: 'bg-yellow-100 text-yellow-700' },
    PRODUCT_DELETED:    { label: 'Product Deleted',    color: 'bg-red-100 text-red-700' },
    PRODUCT_REORDERED:  { label: 'Product Reordered',  color: 'bg-gray-100 text-gray-600' },
    CATEGORY_CREATED:   { label: 'Category Created',   color: 'bg-green-100 text-green-700' },
    CATEGORY_UPDATED:   { label: 'Category Updated',   color: 'bg-yellow-100 text-yellow-700' },
    CATEGORY_DELETED:   { label: 'Category Deleted',   color: 'bg-red-100 text-red-700' },
    CATEGORY_REORDERED: { label: 'Category Reordered', color: 'bg-gray-100 text-gray-600' },
    RATE_CREATED:       { label: 'Rate Created',       color: 'bg-green-100 text-green-700' },
    RATE_UPDATED:       { label: 'Rate Updated',       color: 'bg-yellow-100 text-yellow-700' },
    RATE_DEACTIVATED:   { label: 'Rate Deactivated',   color: 'bg-red-100 text-red-700' },
    DAY_LOCKED:         { label: 'Day Locked',         color: 'bg-red-100 text-red-700' },
    DAY_UNLOCKED:       { label: 'Day Unlocked',       color: 'bg-orange-100 text-orange-700' },
    AUTO_LOCKED:        { label: 'Auto Locked',        color: 'bg-gray-100 text-gray-600' },
    SHIFT_LOCKED:       { label: 'Shift Locked',       color: 'bg-red-100 text-red-700' },
    SHIFT_UNLOCKED:     { label: 'Shift Unlocked',     color: 'bg-orange-100 text-orange-700' },
    SHIFT_FINALIZED:    { label: 'Shift Finalized',    color: 'bg-blue-100 text-blue-700' },
    CUSTOMER_CREATED:      { label: 'Customer Created',      color: 'bg-green-100 text-green-700' },
    CUSTOMER_UPDATED:      { label: 'Customer Updated',      color: 'bg-yellow-100 text-yellow-700' },
    CUSTOMER_DELETED:      { label: 'Customer Deleted',      color: 'bg-red-100 text-red-700' },
    CUSTOMER_RESTORED:     { label: 'Customer Restored',     color: 'bg-green-100 text-green-700' },
    CUSTOMER_REORDERED:    { label: 'Customer Reordered',    color: 'bg-gray-100 text-gray-600' },
    CUSTOMER_CREDIT_RESET: { label: 'Credit Balances Reset', color: 'bg-red-100 text-red-700' },
    LEDGER_ENTRY_CREATED:  { label: 'Ledger Entry Added',    color: 'bg-blue-100 text-blue-700' },
    LEDGER_ENTRY_REVERSED: { label: 'Ledger Entry Reversed', color: 'bg-orange-100 text-orange-700' },
    LEDGER_ENTRY_UPDATED:  { label: 'Payment Edited',        color: 'bg-yellow-100 text-yellow-700' },
    LEDGER_ENTRY_DELETED:  { label: 'Payment Deleted',       color: 'bg-red-100 text-red-700' },
};

const getActionMeta = (action) =>
    ACTION_META[action] || { label: action, color: 'bg-gray-100 text-gray-600' };

const TABLE_LABELS = {
    users:           'Users',
    products:        'Products',
    categories:      'Categories',
    rate_sheet:      'Rate Sheet',
    inventory_locks: 'Day Locks',
    shift_locks:     'Shift Locks',
    daily_inventory: 'Inventory',
    app_settings:    'App Settings',
    customers:       'Customers',
    customer_ledger_entries: 'Customer Ledger',
};

// ─── Before / After value grid ────────────────────────────────────────────────
const ValueDisplay = ({ label, values }) => {
    if (!values) return null;
    const entries = Object.entries(values);
    if (entries.length === 0) return null;
    return (
        <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{label}</p>
            <div className="bg-white rounded-md p-2 space-y-1 border border-gray-200">
                {entries.map(([key, val]) => (
                    <div key={key} className="flex gap-2 text-xs">
                        <span className="font-medium text-gray-500 min-w-[100px] shrink-0">{key}:</span>
                        <span className="text-gray-800 break-all">
                            {val === null || val === undefined ? '—' : String(val)}
                        </span>
                    </div>
                ))}
            </div>
        </div>
    );
};

// ─── Expanded detail row ──────────────────────────────────────────────────────
const ExpandedDetail = ({ log, colSpan }) => (
    <tr>
        <td colSpan={colSpan} className="px-4 py-4 bg-blue-50 border-b border-blue-100">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <ValueDisplay label="Before" values={log.old_values} />
                <ValueDisplay label="After"  values={log.new_values} />
                <div>
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">Details</p>
                    <div className="bg-white rounded-md p-2 space-y-1 border border-gray-200 text-xs">
                        {log.record_id && (
                            <div className="flex gap-2">
                                <span className="font-medium text-gray-500 min-w-[100px] shrink-0">Record ID:</span>
                                <span className="text-gray-800">#{log.record_id}</span>
                            </div>
                        )}
                        <div className="flex gap-2">
                            <span className="font-medium text-gray-500 min-w-[100px] shrink-0">IP Address:</span>
                            <span className="text-gray-800">{log.ip_address || '—'}</span>
                        </div>
                        <div className="flex gap-2">
                            <span className="font-medium text-gray-500 min-w-[100px] shrink-0">Outcome:</span>
                            <span className={`font-semibold ${log.outcome === 'SUCCESS' ? 'text-green-600' : 'text-red-600'}`}>
                                {log.outcome || 'SUCCESS'}
                            </span>
                        </div>
                        <div className="flex gap-2">
                            <span className="font-medium text-gray-500 min-w-[100px] shrink-0">Log ID:</span>
                            <span className="text-gray-400">#{log.id}</span>
                        </div>
                    </div>
                </div>
            </div>
        </td>
    </tr>
);

// ─── Main page ────────────────────────────────────────────────────────────────
const AuditLogs = () => {
    const [logs, setLogs] = useState([]);
    const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 50, totalPages: 1 });
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [notification, setNotification] = useState(null);
    const [expandedRows, setExpandedRows] = useState(new Set());
    const [filterOptions, setFilterOptions] = useState({ actions: [], tableNames: [], users: [] });

    const [filters, setFilters] = useState({
        startDate: getIndiaDate(),
        endDate: getIndiaDate(),
        userId: '',
        action: '',
        tableName: '',
        page: 1
    });

    const fetchFilterOptions = useCallback(async () => {
        try {
            const res = await api.get('/api/audit-logs/filters');
            setFilterOptions(res.data);
        } catch {
            // non-critical
        }
    }, []);

    const startRequest = useLatestRequest();

    const fetchLogs = useCallback(async (activeFilters) => {
        const isLatest = startRequest();
        try {
            setLoading(true);
            setError(null);
            const params = new URLSearchParams();
            params.set('page', activeFilters.page);
            params.set('limit', 50);
            if (activeFilters.startDate) params.set('startDate', activeFilters.startDate);
            if (activeFilters.endDate)   params.set('endDate',   activeFilters.endDate);
            if (activeFilters.userId)    params.set('userId',    activeFilters.userId);
            if (activeFilters.action)    params.set('action',    activeFilters.action);
            if (activeFilters.tableName) params.set('tableName', activeFilters.tableName);

            const res = await api.get(`/api/audit-logs?${params.toString()}`);
            if (!isLatest()) return;
            setLogs(res.data.data);
            setPagination(res.data.pagination);
            setExpandedRows(new Set());
        } catch (err) {
            if (!isLatest()) return;
            setError(err.response?.data?.message || 'Failed to load audit logs');
        } finally {
            if (isLatest()) setLoading(false);
        }
    }, [startRequest]);

    useEffect(() => { fetchFilterOptions(); }, [fetchFilterOptions]);
    useEffect(() => { fetchLogs(filters); }, [filters, fetchLogs]);

    const handleFilterChange = (key, value) =>
        setFilters(prev => ({ ...prev, [key]: value, page: 1 }));

    const handlePageChange = (newPage) =>
        setFilters(prev => ({ ...prev, page: newPage }));

    const toggleRow = (id) =>
        setExpandedRows(prev => {
            const next = new Set(prev);
            next.has(id) ? next.delete(id) : next.add(id);
            return next;
        });

    const formatTimestamp = (ts) =>
        new Date(ts).toLocaleString('en-IN', {
            timeZone: 'Asia/Kolkata',
            day: '2-digit', month: 'short', year: 'numeric',
            hour: '2-digit', minute: '2-digit', hour12: true
        });

    // On iPad (md) we hide the Record column — shown in expanded detail instead
    // colSpan must match the number of visible <th> columns
    const tableColSpan = 6; // toggle + timestamp + user + action + area + details

    return (
        <div className="space-y-4 md:space-y-6">

            {/* ── Header ────────────────────────────────────────────────── */}
            <div className="flex flex-wrap items-start gap-3">
                <div className="p-2 bg-blue-100 rounded-lg shrink-0">
                    <ShieldCheck className="w-5 h-5 md:w-6 md:h-6 text-blue-600" />
                </div>
                <div className="flex-1 min-w-0">
                    <h1 className="text-xl md:text-2xl font-bold text-gray-900 leading-tight">Audit Logs</h1>
                    <p className="text-xs md:text-sm text-gray-500 mt-0.5">
                        Complete history of all actions — super admin only
                    </p>
                </div>
                {/* Fix #3: focus:outline-none prevents blue box flash on click */}
                <button
                    onClick={() => fetchLogs(filters)}
                    className="flex items-center gap-2 px-3 py-2 text-sm text-gray-600 border border-gray-300 rounded-md hover:bg-gray-50 focus:outline-none active:bg-gray-100 shrink-0"
                    title="Refresh"
                >
                    <RefreshCw className="w-4 h-4" />
                    <span className="hidden sm:inline">Refresh</span>
                </button>
            </div>

            {notification && (
                <Notification
                    message={notification.message}
                    type={notification.type}
                    onClose={() => setNotification(null)}
                />
            )}

            {/* ── Filters ───────────────────────────────────────────────── */}
            {/* Fix #2: grid now has md:grid-cols-3 so iPad shows 3 columns instead of 2 */}
            <div className="bg-white rounded-lg shadow p-4">
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
                    <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">From Date</label>
                        <input
                            type="date"
                            value={filters.startDate}
                            max={getIndiaDate()}
                            onChange={e => handleFilterChange('startDate', e.target.value)}
                            className="w-full border border-gray-300 rounded-md px-2 py-2 text-sm focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">To Date</label>
                        <input
                            type="date"
                            value={filters.endDate}
                            max={getIndiaDate()}
                            onChange={e => handleFilterChange('endDate', e.target.value)}
                            className="w-full border border-gray-300 rounded-md px-2 py-2 text-sm focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">User</label>
                        <select
                            value={filters.userId}
                            onChange={e => handleFilterChange('userId', e.target.value)}
                            className="w-full border border-gray-300 rounded-md px-2 py-2 text-sm focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
                        >
                            <option value="">All Users</option>
                            {filterOptions.users.map(u => (
                                <option key={u.id} value={u.id}>{u.username}</option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">Action</label>
                        <select
                            value={filters.action}
                            onChange={e => handleFilterChange('action', e.target.value)}
                            className="w-full border border-gray-300 rounded-md px-2 py-2 text-sm focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
                        >
                            <option value="">All Actions</option>
                            {filterOptions.actions.map(a => (
                                <option key={a} value={a}>{getActionMeta(a).label}</option>
                            ))}
                        </select>
                    </div>
                    <div className="col-span-2 md:col-span-1">
                        <label className="block text-xs font-medium text-gray-600 mb-1">Area</label>
                        <select
                            value={filters.tableName}
                            onChange={e => handleFilterChange('tableName', e.target.value)}
                            className="w-full border border-gray-300 rounded-md px-2 py-2 text-sm focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
                        >
                            <option value="">All Areas</option>
                            {filterOptions.tableNames.map(t => (
                                <option key={t} value={t}>{TABLE_LABELS[t] || t}</option>
                            ))}
                        </select>
                    </div>
                </div>
            </div>

            {/* ── Stats bar ────────────────────────────────────────────── */}
            {!loading && (
                <div className="flex items-center justify-between text-xs md:text-sm text-gray-500 px-1">
                    <span>
                        Showing{' '}
                        <span className="font-semibold text-gray-700">{logs.length}</span>
                        {' '}of{' '}
                        <span className="font-semibold text-gray-700">{pagination.total}</span>{' '}
                        records
                    </span>
                    {pagination.totalPages > 1 && (
                        <span>Page {pagination.page} of {pagination.totalPages}</span>
                    )}
                </div>
            )}

            {/* ── Table ────────────────────────────────────────────────── */}
            {loading ? (
                <div className="flex flex-col items-center justify-center py-16 gap-4">
                    <span className="text-5xl animate-bounce">🥛</span>
                    <p className="text-blue-700 font-semibold tracking-wide">Loading audit logs…</p>
                </div>
            ) : error ? (
                <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-red-700 text-sm">{error}</div>
            ) : logs.length === 0 ? (
                <div className="bg-white rounded-lg shadow p-10 md:p-12 text-center">
                    <Search className="w-8 h-8 md:w-10 md:h-10 text-gray-300 mx-auto mb-3" />
                    <p className="text-gray-500 font-medium">No audit records found</p>
                    <p className="text-gray-400 text-sm mt-1">Try clearing the date filters or adjusting your search</p>
                </div>
            ) : (
                <div className="bg-white rounded-lg shadow overflow-hidden">
                    <div className="overflow-x-auto">
                        {/* Fix #2: reduced cell padding on tablet; "Record" column hidden on md */}
                        <table className="min-w-full divide-y divide-gray-200">
                            <thead className="bg-gray-50">
                                <tr>
                                    <th className="w-8 px-2 md:px-3 py-3" />
                                    <th className="px-3 md:px-5 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider whitespace-nowrap">
                                        Timestamp
                                    </th>
                                    <th className="px-3 md:px-5 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                        Done By
                                    </th>
                                    <th className="px-3 md:px-5 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                        Action
                                    </th>
                                    <th className="px-3 md:px-5 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider hidden md:table-cell">
                                        Area
                                    </th>
                                    <th className="px-3 md:px-5 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                        Details
                                    </th>
                                </tr>
                            </thead>
                            <tbody className="bg-white divide-y divide-gray-200">
                                {logs.map(log => {
                                    const isExpanded = expandedRows.has(log.id);
                                    const meta = getActionMeta(log.action);
                                    const hasDetails = log.old_values || log.new_values || log.ip_address;

                                    return (
                                        <Fragment key={log.id}>
                                            <tr className={`transition-colors ${isExpanded ? 'bg-blue-50' : 'hover:bg-gray-50'}`}>

                                                {/* Expand chevron */}
                                                <td className="px-2 md:px-3 py-3">
                                                    {hasDetails && (
                                                        <button
                                                            onClick={() => toggleRow(log.id)}
                                                            className="text-gray-400 hover:text-blue-600 transition-colors focus:outline-none"
                                                            aria-label={isExpanded ? 'Collapse row' : 'Expand row'}
                                                        >
                                                            {isExpanded
                                                                ? <ChevronUp  className="w-4 h-4" />
                                                                : <ChevronDown className="w-4 h-4" />}
                                                        </button>
                                                    )}
                                                </td>

                                                {/* Timestamp */}
                                                <td className="px-3 md:px-5 py-3 text-xs md:text-sm text-gray-700 whitespace-nowrap">
                                                    {formatTimestamp(log.timestamp)}
                                                </td>

                                                {/* Done by */}
                                                <td className="px-3 md:px-5 py-3 whitespace-nowrap">
                                                    <div className="flex items-center gap-2">
                                                        <div className="w-6 h-6 md:w-7 md:h-7 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-xs font-bold shrink-0">
                                                            {log.user?.username?.charAt(0)?.toUpperCase() || 'S'}
                                                        </div>
                                                        <span className="text-xs md:text-sm font-medium text-gray-800 hidden sm:inline">
                                                            {log.user?.username || 'System'}
                                                        </span>
                                                    </div>
                                                </td>

                                                {/* Action badge */}
                                                <td className="px-3 md:px-5 py-3 whitespace-nowrap">
                                                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${meta.color}`}>
                                                        {meta.label}
                                                    </span>
                                                </td>

                                                {/* Area — hidden on mobile/tablet, visible from md */}
                                                <td className="px-3 md:px-5 py-3 text-xs md:text-sm text-gray-600 whitespace-nowrap hidden md:table-cell">
                                                    {TABLE_LABELS[log.table_name] || log.table_name}
                                                </td>

                                                {/* Details button */}
                                                <td className="px-3 md:px-5 py-3 whitespace-nowrap">
                                                    {hasDetails ? (
                                                        <button
                                                            onClick={() => toggleRow(log.id)}
                                                            className="text-blue-600 hover:text-blue-800 text-xs font-medium focus:outline-none"
                                                        >
                                                            {isExpanded ? 'Hide ▲' : 'View ▼'}
                                                        </button>
                                                    ) : (
                                                        <span className="text-gray-300 text-xs">—</span>
                                                    )}
                                                </td>
                                            </tr>

                                            {/* Expanded detail */}
                                            {isExpanded && (
                                                <ExpandedDetail log={log} colSpan={tableColSpan} />
                                            )}
                                        </Fragment>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>

                    {/* Pagination */}
                    {pagination.totalPages > 1 && (
                        <div className="px-4 md:px-6 py-4 border-t border-gray-200 flex items-center justify-between bg-gray-50">
                            <button
                                onClick={() => handlePageChange(pagination.page - 1)}
                                disabled={pagination.page <= 1}
                                className="px-3 md:px-4 py-2 text-sm border border-gray-300 rounded-md text-gray-700 hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none"
                            >
                                ← Prev
                            </button>
                            <span className="text-xs md:text-sm text-gray-600">
                                Page <span className="font-semibold">{pagination.page}</span>
                                {' '}/ <span className="font-semibold">{pagination.totalPages}</span>
                            </span>
                            <button
                                onClick={() => handlePageChange(pagination.page + 1)}
                                disabled={pagination.page >= pagination.totalPages}
                                className="px-3 md:px-4 py-2 text-sm border border-gray-300 rounded-md text-gray-700 hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none"
                            >
                                Next →
                            </button>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

export default AuditLogs;
