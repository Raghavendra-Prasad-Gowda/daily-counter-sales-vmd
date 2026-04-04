import { useState, useEffect, useCallback } from 'react';
import api from '../api/axios';
import { getIndiaDate, getYesterday } from '../utils/dateUtils';
import PageLoader from '../components/PageLoader';
import Notification from '../components/Notification';
import { ShieldCheck, ChevronDown, ChevronUp, Search, RefreshCw } from 'lucide-react';

// ─── Action badge config ──────────────────────────────────────────────────────
const ACTION_META = {
    // Auth
    LOGIN:              { label: 'Login',              color: 'bg-blue-100 text-blue-700' },
    USER_REGISTERED:    { label: 'User Registered',    color: 'bg-green-100 text-green-700' },

    // User management
    USER_UPDATED:       { label: 'User Updated',       color: 'bg-yellow-100 text-yellow-700' },
    USER_DELETED:       { label: 'User Deleted',       color: 'bg-red-100 text-red-700' },
    PASSWORD_RESET:     { label: 'Password Reset',     color: 'bg-purple-100 text-purple-700' },

    // Settings
    PROFILE_UPDATED:    { label: 'Profile Updated',    color: 'bg-yellow-100 text-yellow-700' },
    PASSWORD_CHANGED:   { label: 'Password Changed',   color: 'bg-purple-100 text-purple-700' },
    SETTINGS_UPDATED:   { label: 'Settings Updated',   color: 'bg-yellow-100 text-yellow-700' },

    // Products
    PRODUCT_CREATED:    { label: 'Product Created',    color: 'bg-green-100 text-green-700' },
    PRODUCT_UPDATED:    { label: 'Product Updated',    color: 'bg-yellow-100 text-yellow-700' },
    PRODUCT_DELETED:    { label: 'Product Deleted',    color: 'bg-red-100 text-red-700' },
    PRODUCT_REORDERED:  { label: 'Product Reordered',  color: 'bg-gray-100 text-gray-600' },

    // Categories
    CATEGORY_CREATED:   { label: 'Category Created',   color: 'bg-green-100 text-green-700' },
    CATEGORY_UPDATED:   { label: 'Category Updated',   color: 'bg-yellow-100 text-yellow-700' },
    CATEGORY_DELETED:   { label: 'Category Deleted',   color: 'bg-red-100 text-red-700' },
    CATEGORY_REORDERED: { label: 'Category Reordered', color: 'bg-gray-100 text-gray-600' },

    // Rates
    RATE_CREATED:       { label: 'Rate Created',       color: 'bg-green-100 text-green-700' },
    RATE_UPDATED:       { label: 'Rate Updated',       color: 'bg-yellow-100 text-yellow-700' },
    RATE_DEACTIVATED:   { label: 'Rate Deactivated',   color: 'bg-red-100 text-red-700' },

    // Locks
    DAY_LOCKED:         { label: 'Day Locked',         color: 'bg-red-100 text-red-700' },
    DAY_UNLOCKED:       { label: 'Day Unlocked',       color: 'bg-orange-100 text-orange-700' },
    AUTO_LOCKED:        { label: 'Auto Locked',        color: 'bg-gray-100 text-gray-600' },
    SHIFT_LOCKED:       { label: 'Shift Locked',       color: 'bg-red-100 text-red-700' },
    SHIFT_UNLOCKED:     { label: 'Shift Unlocked',     color: 'bg-orange-100 text-orange-700' },

    // Inventory
    SHIFT_FINALIZED:    { label: 'Shift Finalized',    color: 'bg-blue-100 text-blue-700' },
};

const getActionMeta = (action) =>
    ACTION_META[action] || { label: action, color: 'bg-gray-100 text-gray-600' };

// ─── Table name → friendly label ─────────────────────────────────────────────
const TABLE_LABELS = {
    users:           'Users',
    products:        'Products',
    categories:      'Categories',
    rate_sheet:      'Rate Sheet',
    inventory_locks: 'Day Locks',
    shift_locks:     'Shift Locks',
    daily_inventory: 'Inventory',
    app_settings:    'App Settings',
};

// ─── Value diff renderer ──────────────────────────────────────────────────────
const ValueDisplay = ({ label, values }) => {
    if (!values) return null;
    const entries = Object.entries(values);
    if (entries.length === 0) return null;

    return (
        <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{label}</p>
            <div className="bg-gray-50 rounded-md p-2 space-y-1 border border-gray-200">
                {entries.map(([key, val]) => (
                    <div key={key} className="flex gap-2 text-xs">
                        <span className="font-medium text-gray-500 min-w-[120px]">{key}:</span>
                        <span className="text-gray-800 break-all">
                            {val === null || val === undefined ? '—' : String(val)}
                        </span>
                    </div>
                ))}
            </div>
        </div>
    );
};

// ─── Expanded row detail ──────────────────────────────────────────────────────
const ExpandedDetail = ({ log }) => (
    <tr>
        <td colSpan={7} className="px-6 py-4 bg-blue-50 border-b border-blue-100">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <ValueDisplay label="Before" values={log.old_values} />
                <ValueDisplay label="After" values={log.new_values} />
                <div>
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">Meta</p>
                    <div className="bg-gray-50 rounded-md p-2 space-y-1 border border-gray-200 text-xs">
                        <div className="flex gap-2">
                            <span className="font-medium text-gray-500 min-w-[120px]">IP Address:</span>
                            <span className="text-gray-800">{log.ip_address || '—'}</span>
                        </div>
                        <div className="flex gap-2">
                            <span className="font-medium text-gray-500 min-w-[120px]">Record ID:</span>
                            <span className="text-gray-800">{log.record_id || '—'}</span>
                        </div>
                        <div className="flex gap-2">
                            <span className="font-medium text-gray-500 min-w-[120px]">Outcome:</span>
                            <span className={`font-semibold ${log.outcome === 'SUCCESS' ? 'text-green-600' : 'text-red-600'}`}>
                                {log.outcome}
                            </span>
                        </div>
                        <div className="flex gap-2">
                            <span className="font-medium text-gray-500 min-w-[120px]">Log ID:</span>
                            <span className="text-gray-400">#{log.id}</span>
                        </div>
                    </div>
                </div>
            </div>
        </td>
    </tr>
);

// ─── Main component ───────────────────────────────────────────────────────────
const AuditLogs = () => {
    const [logs, setLogs] = useState([]);
    const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 50, totalPages: 1 });
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [notification, setNotification] = useState(null);
    const [expandedRows, setExpandedRows] = useState(new Set());
    const [filterOptions, setFilterOptions] = useState({ actions: [], tableNames: [], users: [] });

    // Filters
    const [filters, setFilters] = useState({
        startDate: getYesterday(),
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
            // non-critical — filters still work without dynamic options
        }
    }, []);

    const fetchLogs = useCallback(async (activeFilters) => {
        try {
            setLoading(true);
            setError(null);

            const params = new URLSearchParams();
            params.set('page', activeFilters.page);
            params.set('limit', 50);
            if (activeFilters.startDate) params.set('startDate', activeFilters.startDate);
            if (activeFilters.endDate) params.set('endDate', activeFilters.endDate);
            if (activeFilters.userId) params.set('userId', activeFilters.userId);
            if (activeFilters.action) params.set('action', activeFilters.action);
            if (activeFilters.tableName) params.set('tableName', activeFilters.tableName);

            const res = await api.get(`/api/audit-logs?${params.toString()}`);
            setLogs(res.data.data);
            setPagination(res.data.pagination);
            setExpandedRows(new Set());
        } catch (err) {
            setError(err.response?.data?.message || 'Failed to load audit logs');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchFilterOptions();
    }, [fetchFilterOptions]);

    useEffect(() => {
        fetchLogs(filters);
    }, [filters, fetchLogs]);

    const handleFilterChange = (key, value) => {
        setFilters(prev => ({ ...prev, [key]: value, page: 1 }));
    };

    const handlePageChange = (newPage) => {
        setFilters(prev => ({ ...prev, page: newPage }));
    };

    const toggleRow = (id) => {
        setExpandedRows(prev => {
            const next = new Set(prev);
            next.has(id) ? next.delete(id) : next.add(id);
            return next;
        });
    };

    const formatTimestamp = (ts) => {
        const d = new Date(ts);
        return d.toLocaleString('en-IN', {
            timeZone: 'Asia/Kolkata',
            day: '2-digit', month: 'short', year: 'numeric',
            hour: '2-digit', minute: '2-digit', hour12: true
        });
    };

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex items-center gap-3">
                <div className="p-2 bg-blue-100 rounded-lg">
                    <ShieldCheck className="w-6 h-6 text-blue-600" />
                </div>
                <div>
                    <h1 className="text-2xl font-bold text-gray-900">Audit Logs</h1>
                    <p className="text-sm text-gray-500">Complete history of all actions — visible to super admin only</p>
                </div>
                <button
                    onClick={() => fetchLogs(filters)}
                    className="ml-auto flex items-center gap-2 px-3 py-2 text-sm text-gray-600 border border-gray-300 rounded-md hover:bg-gray-50"
                    title="Refresh"
                >
                    <RefreshCw className="w-4 h-4" />
                    Refresh
                </button>
            </div>

            {notification && (
                <Notification
                    message={notification.message}
                    type={notification.type}
                    onClose={() => setNotification(null)}
                />
            )}

            {/* Filters */}
            <div className="bg-white rounded-lg shadow p-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                    <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">From Date</label>
                        <input
                            type="date"
                            value={filters.startDate}
                            max={getIndiaDate()}
                            onChange={e => handleFilterChange('startDate', e.target.value)}
                            className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:ring-blue-500 focus:border-blue-500"
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">To Date</label>
                        <input
                            type="date"
                            value={filters.endDate}
                            max={getIndiaDate()}
                            onChange={e => handleFilterChange('endDate', e.target.value)}
                            className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:ring-blue-500 focus:border-blue-500"
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">User</label>
                        <select
                            value={filters.userId}
                            onChange={e => handleFilterChange('userId', e.target.value)}
                            className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:ring-blue-500 focus:border-blue-500"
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
                            className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:ring-blue-500 focus:border-blue-500"
                        >
                            <option value="">All Actions</option>
                            {filterOptions.actions.map(a => (
                                <option key={a} value={a}>{getActionMeta(a).label}</option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">Area</label>
                        <select
                            value={filters.tableName}
                            onChange={e => handleFilterChange('tableName', e.target.value)}
                            className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:ring-blue-500 focus:border-blue-500"
                        >
                            <option value="">All Areas</option>
                            {filterOptions.tableNames.map(t => (
                                <option key={t} value={t}>{TABLE_LABELS[t] || t}</option>
                            ))}
                        </select>
                    </div>
                </div>
            </div>

            {/* Stats bar */}
            {!loading && (
                <div className="flex items-center justify-between text-sm text-gray-500">
                    <span>
                        Showing <span className="font-semibold text-gray-700">{logs.length}</span> of{' '}
                        <span className="font-semibold text-gray-700">{pagination.total}</span> records
                    </span>
                    <span>Page {pagination.page} of {pagination.totalPages}</span>
                </div>
            )}

            {/* Table */}
            {loading ? (
                <PageLoader />
            ) : error ? (
                <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-red-700 text-sm">{error}</div>
            ) : logs.length === 0 ? (
                <div className="bg-white rounded-lg shadow p-12 text-center">
                    <Search className="w-10 h-10 text-gray-300 mx-auto mb-3" />
                    <p className="text-gray-500 font-medium">No audit records found</p>
                    <p className="text-gray-400 text-sm mt-1">Try adjusting your filters or date range</p>
                </div>
            ) : (
                <div className="bg-white rounded-lg shadow overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="min-w-full divide-y divide-gray-200">
                            <thead className="bg-gray-50">
                                <tr>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider w-8" />
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Timestamp</th>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Done By</th>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Action</th>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Area</th>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Record</th>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Details</th>
                                </tr>
                            </thead>
                            <tbody className="bg-white divide-y divide-gray-200">
                                {logs.map(log => {
                                    const isExpanded = expandedRows.has(log.id);
                                    const meta = getActionMeta(log.action);
                                    const hasDetails = log.old_values || log.new_values || log.ip_address;

                                    return (
                                        <>
                                            <tr
                                                key={log.id}
                                                className={`hover:bg-gray-50 transition-colors ${isExpanded ? 'bg-blue-50' : ''}`}
                                            >
                                                {/* Expand toggle */}
                                                <td className="px-4 py-4">
                                                    {hasDetails && (
                                                        <button
                                                            onClick={() => toggleRow(log.id)}
                                                            className="text-gray-400 hover:text-blue-600 transition-colors"
                                                            aria-label={isExpanded ? 'Collapse' : 'Expand'}
                                                        >
                                                            {isExpanded
                                                                ? <ChevronUp className="w-4 h-4" />
                                                                : <ChevronDown className="w-4 h-4" />
                                                            }
                                                        </button>
                                                    )}
                                                </td>

                                                {/* Timestamp */}
                                                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">
                                                    {formatTimestamp(log.timestamp)}
                                                </td>

                                                {/* Done by */}
                                                <td className="px-6 py-4 whitespace-nowrap text-sm">
                                                    <div className="flex items-center gap-2">
                                                        <div className="w-7 h-7 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-xs font-bold">
                                                            {log.user?.username?.charAt(0)?.toUpperCase() || 'S'}
                                                        </div>
                                                        <span className="font-medium text-gray-800">
                                                            {log.user?.username || 'System'}
                                                        </span>
                                                    </div>
                                                </td>

                                                {/* Action badge */}
                                                <td className="px-6 py-4 whitespace-nowrap">
                                                    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${meta.color}`}>
                                                        {meta.label}
                                                    </span>
                                                </td>

                                                {/* Table/area */}
                                                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-600">
                                                    {TABLE_LABELS[log.table_name] || log.table_name}
                                                </td>

                                                {/* Record ID */}
                                                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-400">
                                                    {log.record_id ? `#${log.record_id}` : '—'}
                                                </td>

                                                {/* Details toggle */}
                                                <td className="px-6 py-4 whitespace-nowrap text-sm">
                                                    {hasDetails ? (
                                                        <button
                                                            onClick={() => toggleRow(log.id)}
                                                            className="text-blue-600 hover:text-blue-800 text-xs font-medium"
                                                        >
                                                            {isExpanded ? 'Hide ▲' : 'View ▼'}
                                                        </button>
                                                    ) : (
                                                        <span className="text-gray-300 text-xs">—</span>
                                                    )}
                                                </td>
                                            </tr>

                                            {/* Expanded detail row */}
                                            {isExpanded && <ExpandedDetail key={`${log.id}-detail`} log={log} />}
                                        </>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>

                    {/* Pagination */}
                    {pagination.totalPages > 1 && (
                        <div className="px-6 py-4 border-t border-gray-200 flex items-center justify-between bg-gray-50">
                            <button
                                onClick={() => handlePageChange(pagination.page - 1)}
                                disabled={pagination.page <= 1}
                                className="px-4 py-2 text-sm border border-gray-300 rounded-md text-gray-700 hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                                ← Previous
                            </button>
                            <span className="text-sm text-gray-600">
                                Page <span className="font-semibold">{pagination.page}</span> of{' '}
                                <span className="font-semibold">{pagination.totalPages}</span>
                            </span>
                            <button
                                onClick={() => handlePageChange(pagination.page + 1)}
                                disabled={pagination.page >= pagination.totalPages}
                                className="px-4 py-2 text-sm border border-gray-300 rounded-md text-gray-700 hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed"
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
