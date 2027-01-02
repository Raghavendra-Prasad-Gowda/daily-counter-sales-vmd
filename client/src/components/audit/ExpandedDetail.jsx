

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

export default ExpandedDetail;
