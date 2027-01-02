import { getIndiaDate } from '../../utils/dateUtils';
import { getActionMeta, TABLE_LABELS } from '../../utils/auditLabels';

/** Narrow the log by date range, who did it, the action and the area. */
const AuditFilters = ({ filters, options, onChange }) => (
    <div className="bg-white rounded-lg shadow p-4">
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
            <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">From Date</label>
                <input
                    type="date"
                    value={filters.startDate}
                    max={getIndiaDate()}
                    onChange={e => onChange('startDate', e.target.value)}
                    className="w-full border border-gray-300 rounded-md px-2 py-2 text-sm focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
                />
            </div>
            <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">To Date</label>
                <input
                    type="date"
                    value={filters.endDate}
                    max={getIndiaDate()}
                    onChange={e => onChange('endDate', e.target.value)}
                    className="w-full border border-gray-300 rounded-md px-2 py-2 text-sm focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
                />
            </div>
            <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">User</label>
                <select
                    value={filters.userId}
                    onChange={e => onChange('userId', e.target.value)}
                    className="w-full border border-gray-300 rounded-md px-2 py-2 text-sm focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
                >
                    <option value="">All Users</option>
                    {options.users.map(u => (
                        <option key={u.id} value={u.id}>{u.username}</option>
                    ))}
                </select>
            </div>
            <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Action</label>
                <select
                    value={filters.action}
                    onChange={e => onChange('action', e.target.value)}
                    className="w-full border border-gray-300 rounded-md px-2 py-2 text-sm focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
                >
                    <option value="">All Actions</option>
                    {options.actions.map(a => (
                        <option key={a} value={a}>{getActionMeta(a).label}</option>
                    ))}
                </select>
            </div>
            <div className="col-span-2 md:col-span-1">
                <label className="block text-xs font-medium text-gray-600 mb-1">Area</label>
                <select
                    value={filters.tableName}
                    onChange={e => onChange('tableName', e.target.value)}
                    className="w-full border border-gray-300 rounded-md px-2 py-2 text-sm focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
                >
                    <option value="">All Areas</option>
                    {options.tableNames.map(t => (
                        <option key={t} value={t}>{TABLE_LABELS[t] || t}</option>
                    ))}
                </select>
            </div>
        </div>
    </div>
);

export default AuditFilters;
