import { Pencil, Trash2 } from 'lucide-react';
import InlineLoader from '../InlineLoader';
import { formatRupees } from '../../utils/constants';
import { formatBalance } from '../../utils/balance';
import { formatShortDate } from '../../utils/dateUtils';
import { ENTRY_TYPE_LABELS } from '../../utils/ledgerEntry';

/** The salesperson's view of a ledger: rows they may no longer change are bold and have no actions. */
const SalesLedgerTable = ({ ledger, loading, onEdit, onDelete }) => (
    <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-auto overscroll-contain max-h-[70vh]" aria-label="Ledger entries" tabIndex={0}>
        <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-blue-50 border-b border-blue-100 sticky top-0 z-10">
                <tr>
                    {['Date', 'Type', 'Products', 'Note', 'Added By'].map(h => (
                        <th key={h} className="px-4 py-3 text-sm font-bold text-blue-800 uppercase tracking-wide">{h}</th>
                    ))}
                    <th className="px-4 py-3 text-sm font-bold text-blue-800 uppercase tracking-wide">Amount</th>
                    <th className="px-4 py-3 text-sm font-bold text-blue-800 uppercase tracking-wide">Balance</th>
                    <th className="px-4 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Action</th>
                </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
                {loading && !ledger && <tr><td colSpan="8"><InlineLoader message="Loading ledger…" /></td></tr>}
                {ledger && ledger.entries.length === 0 && (
                    <tr><td colSpan="8" className="px-6 py-8 text-center text-gray-500">No entries yet</td></tr>
                )}
                {ledger?.entries.map(e => (
                    <tr key={e.id} data-locked={!e.can_edit}
                        className={`${e.is_reversed || e.type === 'REVERSAL' ? 'bg-gray-50 text-gray-400' : ''} ${e.can_edit ? '' : 'font-bold [&_*]:font-bold'}`}>
                        <td className="px-4 py-3 text-sm whitespace-nowrap">{formatShortDate(e.entry_date)}</td>
                        <td className="px-4 py-3 text-sm whitespace-nowrap">
                            {ENTRY_TYPE_LABELS[e.type]}
                            {e.payment_mode && <span className="ml-1 text-xs text-gray-500">({e.payment_mode})</span>}
                        </td>
                        <td className="px-4 py-3 text-sm">
                            {e.products?.length > 0 ? e.products.map(p => (
                                <span key={p.id} className="mr-1 px-2 py-0.5 text-xs font-medium rounded-full bg-blue-100 text-blue-800 whitespace-nowrap">
                                    {p.name}{p.quantity != null && ` × ${p.quantity}${p.unit ? ` ${p.unit}` : ''}`}
                                </span>
                            )) : '—'}
                        </td>
                        <td className="px-4 py-3 text-sm whitespace-pre-wrap break-words max-w-xs">{e.note || '—'}</td>
                        <td className="px-4 py-3 text-sm whitespace-nowrap">{e.created_by_name || '—'}</td>
                        <td className={`px-4 py-3 text-sm font-medium whitespace-nowrap ${e.signed_amount > 0 ? 'text-red-600' : 'text-green-600'}`}>
                            {e.signed_amount > 0 ? '+' : '−'}{formatRupees(e.amount)}
                        </td>
                        <td className="px-4 py-3 text-sm font-semibold whitespace-nowrap">{formatBalance(e.running_balance)}</td>
                        <td className="px-4 py-3 text-center">
                            {e.can_edit && (
                                <div className="flex items-center justify-center gap-3">
                                    <button type="button" onClick={() => onEdit(e)} className="text-blue-600 hover:text-blue-800" title="Edit entry" aria-label="Edit entry">
                                        <Pencil className="w-4 h-4" />
                                    </button>
                                    <button type="button" onClick={() => onDelete(e)} className="text-red-600 hover:text-red-800" title="Delete entry" aria-label="Delete entry">
                                        <Trash2 className="w-4 h-4" />
                                    </button>
                                </div>
                            )}
                        </td>
                    </tr>
                ))}
            </tbody>
        </table>
    </div>
);

export default SalesLedgerTable;
