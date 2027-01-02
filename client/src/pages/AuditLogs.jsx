import { useState, useEffect, useCallback } from 'react';
import api from '../api/axios';
import { useLatestRequest } from '../utils/useLatestRequest';
import { getIndiaDate } from '../utils/dateUtils';
import Notification from '../components/Notification';
import { Search, RefreshCw } from 'lucide-react';
import PageHeader from '../components/PageHeader';
import { errorMessage } from '../utils/apiError';
import AuditFilters from '../components/audit/AuditFilters';
import AuditTable from '../components/audit/AuditTable';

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
            setError(errorMessage(err, 'Failed to load audit logs'));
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

    return (
        <div className="space-y-4 md:space-y-6">

            {/* ── Header ────────────────────────────────────────────────── */}
            <PageHeader title="Audit Logs" subtitle="Complete history of all actions — super admin only">
                <button
                    onClick={() => fetchLogs(filters)}
                    className="flex items-center gap-2 px-3 py-2 text-sm text-gray-600 border border-gray-300 rounded-md hover:bg-gray-50 focus:outline-none active:bg-gray-100 shrink-0"
                    title="Refresh"
                >
                    <RefreshCw className="w-4 h-4" />
                    Refresh
                </button>
            </PageHeader>

            {notification && (
                <Notification
                    message={notification.message}
                    type={notification.type}
                    onClose={() => setNotification(null)}
                />
            )}

            <AuditFilters filters={filters} options={filterOptions} onChange={handleFilterChange} />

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
                <AuditTable logs={logs} expandedRows={expandedRows} onToggle={toggleRow} pagination={pagination} onPageChange={handlePageChange} />
            )}
        </div>
    );
};

export default AuditLogs;
