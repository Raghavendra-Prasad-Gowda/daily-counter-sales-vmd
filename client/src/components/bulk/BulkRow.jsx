import { X } from 'lucide-react';
import { balanceTextClass, formatBalance } from '../../utils/balance';
import { cleanAmount } from '../../utils/bulkEntry';

/** One chosen customer: balance before and after, items, amount. `failureMessage` marks the row that was refused. */
const BulkRow = ({ row: r, recovery, failureMessage, summary, onOpenItems, onChange, onRemove, onKeyDown }) => {
    const failed = failureMessage !== null;
    return (
        <li aria-label={r.customer.name} className={`p-3 ${failed ? 'bg-red-50' : r.value > 0 ? 'bg-blue-50/60' : ''}`}>
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                <div className="w-full sm:w-auto sm:flex-1 min-w-0">
                    <p className="font-semibold text-gray-900 truncate">{r.customer.name}</p>
                    <p className="text-sm text-gray-600">
                        {r.value > 0
                            ? <>{formatBalance(r.balance)} → <span className={`font-bold ${balanceTextClass(r.after)}`}>{formatBalance(r.after)}</span></>
                            : <span className={balanceTextClass(r.balance)}>{formatBalance(r.balance)}</span>}
                    </p>
                </div>
                <div className="ml-auto flex items-center gap-2">
                {!recovery && (
                    <button type="button" onClick={onOpenItems}
                        className="min-h-[44px] px-2 sm:px-4 rounded-lg border border-gray-300 bg-white text-sm font-semibold text-blue-700 whitespace-nowrap">
                        {r.items.length === 0 ? '+ Items' : `${r.items.length} ${r.items.length === 1 ? 'item' : 'items'}`}
                    </button>
                )}
                {recovery && r.balance > 0 && (
                    <button type="button" onClick={() => onChange({ amount: String(r.balance) })} aria-label={`Full amount for ${r.customer.name}`}
                        className="min-h-[44px] px-3 sm:px-4 rounded-lg border border-green-300 bg-white text-sm font-semibold text-green-700">Full</button>
                )}
                <input type="text" inputMode="decimal" enterKeyHint="next" value={r.amount} placeholder="0" data-amount onKeyDown={onKeyDown}
                    aria-label={`Amount for ${r.customer.name}`}
                    onChange={e => onChange({ amount: cleanAmount(e.target.value) })}
                    className={`w-24 sm:w-36 min-h-[48px] border-2 rounded-lg px-2 text-right text-lg font-bold bg-white ${failed || r.value <= 0 ? 'border-red-400' : 'border-blue-600'}`} />
                <button type="button" onClick={onRemove} aria-label={`Remove ${r.customer.name}`}
                    className="w-11 h-11 shrink-0 flex items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-500">
                    <X className="w-4 h-4" />
                </button>
                </div>
            </div>
            {!recovery && summary.length > 0 && (
                <button type="button" onClick={onOpenItems}
                    className="mt-2 w-full min-h-[44px] text-left px-3 py-2 rounded-lg border border-dashed border-blue-500 bg-white text-sm text-blue-900">
                    {summary.slice(0, 2).join(', ')}{summary.length > 2 && ` +${summary.length - 2} more`}
                </button>
            )}
            {failed && <p className="mt-2 text-sm font-semibold text-red-800">{failureMessage}</p>}
        </li>
    );
};

export default BulkRow;
