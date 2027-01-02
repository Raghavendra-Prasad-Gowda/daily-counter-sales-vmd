import clsx from 'clsx';
import { CheckCircle, Clock, Users } from 'lucide-react';
import { formatFinalizedAt } from '../../utils/sheetFormat';

// ─────────────────────────────────────────────────────────────────────────────
// ShiftStatusBar
// ─────────────────────────────────────────────────────────────────────────────
const ShiftStatusBar = ({ shifts }) => {
    if (!shifts || shifts.length === 0) return null;
    return (
        <div className="flex flex-wrap gap-3 p-4 bg-white rounded-xl border border-gray-200 shadow-sm">
            {shifts.map((shift) => (
                <div
                    key={shift.shift_id}
                    className={clsx(
                        'flex items-center gap-3 px-4 py-3 rounded-xl border flex-1 min-w-[160px] md:min-w-[200px]',
                        shift.is_finalized ? 'bg-green-50 border-green-200' : 'bg-amber-50 border-amber-200'
                    )}
                >
                    <div className={clsx(
                        'w-10 h-10 md:w-9 md:h-9 rounded-full flex items-center justify-center shrink-0',
                        shift.is_finalized ? 'bg-green-100' : 'bg-amber-100'
                    )}>
                        {shift.is_finalized
                            ? <CheckCircle className="w-5 h-5 text-green-600" />
                            : <Clock className="w-5 h-5 text-amber-600" />}
                    </div>
                    <div className="min-w-0">
                        <p className={clsx(
                            'text-sm font-bold truncate',
                            shift.is_finalized ? 'text-green-800' : 'text-amber-800'
                        )}>
                            {shift.shift_name}
                        </p>
                        {shift.user_names && shift.user_names.length > 0 && (
                            <p className="text-xs text-gray-500 flex items-center gap-1 mt-0.5">
                                <Users className="w-3 h-3" />
                                {shift.user_names.join(', ')}
                            </p>
                        )}
                        {shift.is_finalized ? (
                            <p className="text-xs text-green-700 mt-0.5 flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                {formatFinalizedAt(shift.finalized_at)
                                    ? `Finalized at ${formatFinalizedAt(shift.finalized_at)}`
                                    : `Finalized by ${shift.finalized_by || 'system'}`}
                            </p>
                        ) : (
                            <p className="text-xs text-amber-700 mt-0.5">Pending finalization</p>
                        )}
                    </div>
                </div>
            ))}
        </div>
    );
};

export default ShiftStatusBar;
