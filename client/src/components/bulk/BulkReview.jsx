import { formatRupees } from '../../utils/constants';
import { formatBalance } from '../../utils/balance';

/** The list to check before everything is saved together. */
const BulkReview = ({ view, recovery, total, itemText, saving, onEdit, onSave }) => (
<>
    <ul aria-label="Entries to save" className="bg-white rounded-xl border border-gray-200 shadow-sm divide-y divide-gray-200">
        {view.map(r => (
            <li key={r.id} className="flex items-center justify-between gap-4 p-3">
                <div className="min-w-0">
                    <p className="font-semibold text-gray-900 truncate">{r.customer.name}</p>
                    <p className="text-sm text-gray-600">
                        {[recovery ? '' : (r.items.map(itemText).filter(Boolean).join(', ') || 'No items'), r.note.trim()].filter(Boolean).join(' · ')}
                    </p>
                </div>
                <div className="text-right whitespace-nowrap">
                    <p className={`text-lg font-extrabold ${recovery ? 'text-green-700' : 'text-red-700'}`}>{formatRupees(r.value)}</p>
                    <p className="text-sm text-gray-600">{formatBalance(r.balance)} → {formatBalance(r.after)}</p>
                </div>
            </li>
        ))}
        <li className="flex items-baseline justify-between gap-3 p-4">
            <span className="text-sm text-gray-600">{recovery ? 'Recovery' : 'Credit given'}</span>
            <span className="text-2xl font-extrabold text-gray-900">{formatRupees(total)}</span>
        </li>
    </ul>
    <div className="flex gap-3">
        <button type="button" disabled={saving} onClick={onEdit} className="flex-1 min-h-[52px] rounded-lg border border-gray-300 bg-white font-semibold text-gray-700">Edit</button>
        <button type="button" disabled={saving} onClick={onSave} className="flex-[2] min-h-[52px] rounded-lg bg-green-700 text-white text-lg font-bold disabled:opacity-60">
            {saving ? 'Saving…' : `Save all ${formatRupees(total)}`}
        </button>
    </div>
</>
);

export default BulkReview;
