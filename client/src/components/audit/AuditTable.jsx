import { ChevronDown, ChevronUp } from 'lucide-react';
import { getActionMeta, TABLE_LABELS } from '../../utils/auditLabels';
import ExpandedDetail from './ExpandedDetail';

// One column each: toggle, timestamp, user, action, area (hidden below md), details
const COLUMNS = 6;

const formatTimestamp = (ts) =>
    new Date(ts).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit', month: 'short', year: 'numeric',
        hour: '2-digit', minute: '2-digit', hour12: true
    });

const AuditRow = ({ log, isExpanded, onToggle }) => {
    const meta = getActionMeta(log.action);
    const hasDetails = log.old_values || log.new_values || log.ip_address;

    return (
        <>
            <tr className={`transition-colors ${isExpanded ? 'bg-blue-50' : 'hover:bg-gray-50'}`}>

                {/* Expand chevron */}
                <td className="px-2 md:px-3 py-3">
                    {hasDetails && (
                        <button
                            onClick={() => onToggle(log.id)}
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
                            onClick={() => onToggle(log.id)}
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
                <ExpandedDetail log={log} colSpan={COLUMNS} />
            )}
        </>
    );
};

const Pagination = ({ pagination, onPageChange }) => (
    <div className="px-4 md:px-6 py-4 border-t border-gray-200 flex items-center justify-between bg-gray-50">
        <button
            onClick={() => onPageChange(pagination.page - 1)}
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
            onClick={() => onPageChange(pagination.page + 1)}
            disabled={pagination.page >= pagination.totalPages}
            className="px-3 md:px-4 py-2 text-sm border border-gray-300 rounded-md text-gray-700 hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none"
        >
            Next →
        </button>
    </div>
);

const AuditTable = ({ logs, expandedRows, onToggle, pagination, onPageChange }) => (
    <div className="bg-white rounded-lg shadow overflow-hidden">
        <div className="overflow-x-auto">
            {/* Fix #2: reduced cell padding on tablet; "Record" column hidden on md */}
            <table className="min-w-full divide-y divide-gray-200">
                <thead className="bg-gray-50">
                    <tr>
                        <th className="w-8 px-2 md:px-3 py-3" />
                        <th className="px-3 md:px-5 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider whitespace-nowrap">
                            Timestamp
                        </th>
                        <th className="px-3 md:px-5 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider">
                            Done By
                        </th>
                        <th className="px-3 md:px-5 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider">
                            Action
                        </th>
                        <th className="px-3 md:px-5 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider hidden md:table-cell">
                            Area
                        </th>
                        <th className="px-3 md:px-5 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider">
                            Details
                        </th>
                    </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-200">
                    {logs.map(log => (
                        <AuditRow key={log.id} log={log} isExpanded={expandedRows.has(log.id)} onToggle={onToggle} />
                    ))}
                </tbody>
            </table>
        </div>

        {pagination.totalPages > 1 && <Pagination pagination={pagination} onPageChange={onPageChange} />}
    </div>
);

export default AuditTable;
