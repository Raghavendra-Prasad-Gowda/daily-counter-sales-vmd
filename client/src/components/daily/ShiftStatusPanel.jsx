import { Lock, Unlock, CheckCircle, Clock } from 'lucide-react';

/** Admin: who has submitted, with the stock and customer credit locks of each shift. */
const ShiftStatusPanel = ({ shiftLocks, busy, onChange }) => (
    <div className="bg-white rounded-2xl border border-gray-200 shadow-md p-6">
        <h3 className="text-lg font-bold text-gray-800 mb-4">Shift Submission Status</h3>
        <div className="flex flex-wrap gap-4">
            {shiftLocks.map(sl => (
                <div
                    key={sl.shift_id}
                    className={`flex-1 min-w-[200px] rounded-xl border p-4 ${sl.is_locked
                        ? 'bg-green-50 border-green-200'
                        : 'bg-gray-50 border-gray-200'
                        }`}
                >
                    <div className="flex items-center justify-between mb-2">
                        <div>
                            <span className="font-bold text-gray-800">{sl.shift_name}</span>
                            <span className="ml-2 text-xs text-gray-500">({sl.login_time})</span>
                        </div>
                        {sl.is_locked
                            ? <CheckCircle className="w-5 h-5 text-green-600" />
                            : <Clock className="w-5 h-5 text-gray-400" />}
                    </div>

                    {sl.is_locked ? (
                        <div className="text-xs text-green-700 mb-3">
                            <p>Submitted</p>
                            {sl.locked_at && <p>{new Date(sl.locked_at).toLocaleTimeString()}</p>}
                            {sl.locked_by && <p>by {sl.locked_by.username}</p>}
                        </div>
                    ) : sl.locked_by ? (
                        <p className="text-xs text-orange-600 mb-3">Unlocked — open for re-editing</p>
                    ) : (
                        <p className="text-xs text-gray-500 mb-3">Not yet submitted</p>
                    )}

                    <div className="space-y-2">
                        {[
                            { scope: 'stock', title: 'Stock entries', locked: sl.is_locked },
                            { scope: 'credit', title: 'Customer credit', locked: sl.credit_locked }
                        ].map(({ scope, title, locked }) => (
                            <div key={scope} className="flex items-center justify-between gap-2">
                                <span className={`text-xs font-medium ${locked ? 'text-red-700' : 'text-gray-600'}`}>
                                    {title}: {locked ? 'Locked' : 'Open'}
                                </span>
                                <button
                                    onClick={() => onChange(sl.shift_id, sl.shift_name, scope, !locked)}
                                    disabled={busy}
                                    aria-label={`${locked ? 'Unlock' : 'Lock'} ${title} for ${sl.shift_name}`}
                                    className={`text-xs px-3 py-1.5 rounded-lg font-medium disabled:opacity-50 flex items-center gap-1 ${locked
                                        ? 'bg-orange-100 text-orange-700 hover:bg-orange-200'
                                        : 'bg-blue-100 text-blue-700 hover:bg-blue-200'}`}
                                >
                                    {locked ? <><Unlock className="w-3 h-3" /> Unlock</> : <><Lock className="w-3 h-3" /> Lock</>}
                                </button>
                            </div>
                        ))}
                    </div>
                </div>
            ))}
        </div>
    </div>
);

export default ShiftStatusPanel;
