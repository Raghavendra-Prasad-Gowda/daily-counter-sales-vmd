import { Pencil, Trash2 } from 'lucide-react';
import InlineLoader from '../InlineLoader';
import { formatRupees } from '../../utils/constants';
import { formatBalance } from '../../utils/balance';
import { formatShortDate } from '../../utils/dateUtils';
import { ENTRY_TYPE_LABELS } from '../../utils/ledgerEntry';

/** The admin's view of one customer's history, newest first. */
const LedgerTable = ({ entries, loading, filtered, canEdit, onEdit, onDelete }) => (
    <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-auto overscroll-contain max-h-[70vh]" aria-label="Ledger entries" tabIndex={0}>
        <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-blue-50 border-b border-blue-100 sticky top-0 z-10">
                <tr>
                    <th className="px-1.5 xl:px-4 py-3 text-xs xl:text-sm font-bold text-blue-800 uppercase tracking-wide">Date</th>
                    <th className="px-1.5 xl:px-4 py-3 text-xs xl:text-sm font-bold text-blue-800 uppercase tracking-wide">Type</th>
                    <th className="px-1.5 xl:px-4 py-3 text-xs xl:text-sm font-bold text-blue-800 uppercase tracking-wide">Products</th>
                    <th className="px-1.5 xl:px-4 py-3 text-xs xl:text-sm font-bold text-blue-800 uppercase tracking-wide">Note</th>
                    <th className="px-1.5 xl:px-4 py-3 text-xs xl:text-sm font-bold text-blue-800 uppercase tracking-wide">Added By</th>
                    <th className="px-1.5 xl:px-4 py-3 text-xs xl:text-sm font-bold text-blue-800 uppercase tracking-wide">Amount</th>
                    <th className="px-1.5 xl:px-4 py-3 text-xs xl:text-sm font-bold text-blue-800 uppercase tracking-wide">Balance</th>
                    <th className="px-1.5 xl:px-4 py-3 text-center text-xs xl:text-sm font-bold text-blue-800 uppercase tracking-wide">Action</th>
                </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
                {loading && entries.length === 0 && (
                    <tr><td colSpan="8"><InlineLoader message="Loading ledger…" /></td></tr>
                )}
                {!loading && entries.length === 0 && (
                    <tr><td colSpan="8" className="px-6 py-8 text-center text-gray-500">{filtered ? 'No entries match these filters' : 'No entries yet'}</td></tr>
                )}
                {entries.map((e) => (
                    <tr key={e.id} className={e.is_reversed || e.type === 'REVERSAL' ? 'bg-gray-50 text-gray-400' : 'hover:bg-gray-50'}>
                        <td className="px-1.5 xl:px-4 py-3 text-xs xl:text-sm whitespace-nowrap">{formatShortDate(e.entry_date)}</td>
                        <td className="px-1.5 xl:px-4 py-3 text-xs xl:text-sm xl:whitespace-nowrap">
                            {ENTRY_TYPE_LABELS[e.type]}
                            {e.payment_mode && <span className="ml-1 text-xs text-gray-500">({e.payment_mode})</span>}
                            {e.is_reversed && <span className="ml-2 text-xs font-semibold text-amber-600">Reversed</span>}
                        </td>
                        <td className="px-1.5 xl:px-4 py-3 text-xs xl:text-sm">
                            {e.products?.length > 0 ? (
                                <div className="flex flex-col items-center gap-1 min-w-[5rem] xl:min-w-[8rem]">
                                    {e.products.map(p => (
                                        <span key={p.id} className="px-2 py-0.5 text-xs font-medium rounded-full bg-blue-100 text-blue-800 whitespace-nowrap">
                                            {p.name}{p.quantity != null && <span className="font-semibold"> × {p.quantity}{p.unit ? ` ${p.unit}` : ''}</span>}
                                        </span>
                                    ))}
                                </div>
                            ) : '—'}
                        </td>
                        <td className="px-1.5 xl:px-4 py-3 text-xs xl:text-sm whitespace-pre-wrap break-words max-w-[10rem] xl:max-w-xs">{e.note || '—'}</td>
                        <td className="px-1.5 xl:px-4 py-3 text-xs xl:text-sm xl:whitespace-nowrap">
                            {e.created_by_name ? (
                                <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-purple-100 text-purple-800">{e.created_by_name}</span>
                            ) : '—'}
                        </td>
                        <td className={`px-1.5 xl:px-4 py-3 text-xs xl:text-sm font-medium whitespace-nowrap ${e.signed_amount > 0 ? 'text-red-600' : 'text-green-600'}`}>
                            {e.signed_amount > 0 ? '+' : '−'}{formatRupees(e.amount)}
                        </td>
                        <td className={`px-1.5 xl:px-4 py-3 text-xs xl:text-sm font-semibold whitespace-nowrap ${e.running_balance < 0 ? 'text-purple-600' : ''}`}>{formatBalance(e.running_balance)}</td>
                        <td className="px-1.5 xl:px-4 py-3 text-center">
                            {canEdit && !e.is_reversed && e.type !== 'REVERSAL' && (
                                <div className="flex items-center justify-center gap-3">
                                    <button onClick={() => onEdit(e)} className="text-blue-600 hover:text-blue-800" title="Edit entry" aria-label="Edit entry">
                                        <Pencil className="w-4 h-4" />
                                    </button>
                                    <button onClick={() => onDelete(e)} className="text-red-600 hover:text-red-800" title="Delete entry" aria-label="Delete entry">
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

export default LedgerTable;
