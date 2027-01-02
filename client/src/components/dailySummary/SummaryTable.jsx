import { Link } from 'react-router-dom';
import { BookOpen } from 'lucide-react';
import InlineLoader from '../InlineLoader';
import { formatRupees } from '../../utils/constants';
import { balanceTextClass, formatBalance } from '../../utils/balance';

const MODE_LABELS = { CASH: 'Cash', UPI: 'UPI', BANK: 'Bank' };
const formatProduct = (p) => `${p.name}${p.quantity == null ? '' : ` × ${p.quantity}${p.unit ? ` ${p.unit}` : ''}`}`;

const HEAD = 'px-3 md:px-6 py-3 text-[11px] sm:text-xs font-bold text-blue-800 uppercase tracking-wide align-bottom';
const CELL = 'px-3 md:px-6 py-3 sm:py-4 text-xs sm:text-sm whitespace-nowrap';

const SummaryRow = ({ row: r, view, salesperson }) => {
    const isCredit = view === 'credit';
    const isRecovery = view === 'recovery';

    return (
        <tr className="hover:bg-gray-50">
            <td className="px-3 md:px-6 py-3 sm:py-4 text-xs sm:text-sm">
                <div className="font-medium text-gray-900">{r.name}</div>
                {r.mobile && <div className="text-[11px] sm:text-xs text-gray-500">{r.mobile}</div>}
            </td>
            {!isRecovery && (
                <td className={`${CELL} ${r.credit_given > 0 ? 'font-semibold text-red-600' : 'text-gray-400'}`}>
                    {r.credit_given > 0 ? formatRupees(r.credit_given) : '—'}
                </td>
            )}
            {!isCredit && (
                <td className={`${CELL} ${r.recovered > 0 ? 'font-semibold text-green-600' : 'text-gray-400'}`}>
                    {r.recovered > 0 ? formatRupees(r.recovered) : '—'}
                </td>
            )}
            {isCredit && (
                <td className="px-3 md:px-6 py-3 sm:py-4 text-xs sm:text-sm">
                    {(r.products || []).length === 0 ? <span className="text-gray-400">—</span> : (
                        <div className="flex flex-wrap gap-1">
                            {r.products.map(p => (
                                <span key={p.id} className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 text-[11px] sm:text-xs whitespace-nowrap">{formatProduct(p)}</span>
                            ))}
                        </div>
                    )}
                </td>
            )}
            {isRecovery && (
                <td className="px-3 md:px-6 py-3 sm:py-4 text-xs sm:text-sm text-gray-700 whitespace-nowrap">
                    {(r.payment_modes || []).map(m => MODE_LABELS[m] || m).join(', ') || '—'}
                </td>
            )}
            {view && (
                <td className="px-3 md:px-6 py-3 sm:py-4 text-xs sm:text-sm whitespace-nowrap">
                    {(r.added_by || []).length === 0 ? <span className="text-gray-400">—</span> : r.added_by.map(n => (
                        <span key={n} className="mr-1 px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 text-[11px] sm:text-xs">{n}</span>
                    ))}
                </td>
            )}
            <td className={`${CELL} font-semibold ${balanceTextClass(r.balance_owed)}`}>
                {formatBalance(r.balance_owed)}
            </td>
            {!salesperson && <td className="px-2 sm:px-4 py-3 sm:py-4 text-center">
                <Link to={`/customers/${r.customer_id}`} className="inline-flex text-blue-600 hover:text-blue-900"
                    title={`Open ledger for ${r.name}`} aria-label={`Open ledger for ${r.name}`}>
                    <BookOpen className="w-4 h-4 sm:w-5 sm:h-5" />
                </Link>
            </td>}
        </tr>
    );
};

const TotalsFoot = ({ totals, count, view, salesperson }) => {
    const isCredit = view === 'credit';
    const isRecovery = view === 'recovery';

    return (
        <tfoot className="bg-gray-50 border-t-2 border-gray-200">
            <tr>
                <th scope="row" className="px-3 md:px-6 py-3 text-xs sm:text-sm font-bold text-gray-700">
                    Total ({count} {count === 1 ? 'customer' : 'customers'})
                </th>
                {!isRecovery && <td className={`${CELL} py-3 font-bold text-red-600`}>{formatRupees(totals.credit_given)}</td>}
                {!isCredit && <td className={`${CELL} py-3 font-bold text-green-600`}>{formatRupees(totals.recovered)}</td>}
                {view && <td colSpan="2" />}
                <td className={`${CELL} py-3 font-bold text-gray-900`}>{formatRupees(totals.balance_owed)}</td>
                {!salesperson && <td />}
            </tr>
        </tfoot>
    );
};

const SummaryTable = ({ rows, totals, pagination, loading, view, salesperson, labels }) => {
    const isCredit = view === 'credit';
    const isRecovery = view === 'recovery';
    // A salesperson sees no per-customer ledger link (read-only; their ledger lives on the Customer Credit page).
    const columns = (view ? 6 : 5) - (salesperson ? 1 : 0);

    return (
        <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
                <thead className="bg-blue-50 border-b border-blue-100">
                    <tr>
                        <th className={HEAD}>Customer</th>
                        {!isRecovery && <th className={HEAD}>{labels.credit}</th>}
                        {!isCredit && <th className={HEAD}>{labels.recovered}</th>}
                        {isCredit && <th className={HEAD}>Products</th>}
                        {isRecovery && <th className={HEAD}>Mode</th>}
                        {view && <th className={HEAD}>Added by</th>}
                        <th className={HEAD}>{labels.owes}</th>
                        {!salesperson && <th className="px-2 sm:px-4 py-3 text-center text-xs font-bold text-blue-800 uppercase tracking-wide align-bottom"><span className="sr-only sm:not-sr-only">Ledger</span></th>}
                    </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                    {loading && (
                        <tr><td colSpan={columns}><InlineLoader message="Loading summary…" /></td></tr>
                    )}
                    {!loading && rows.length === 0 && (
                        <tr><td colSpan={columns} className="px-6 py-8 text-center text-gray-500">
                            {isCredit ? 'No credit given on this day' : isRecovery ? 'No payments received on this day' : 'No credit given or payments received on this day'}
                        </td></tr>
                    )}
                    {!loading && rows.map((r) => (
                        <SummaryRow key={r.customer_id} row={r} view={view} salesperson={salesperson} />
                    ))}
                </tbody>
                {!loading && rows.length > 0 && (
                    <TotalsFoot totals={totals} count={pagination?.total ?? rows.length} view={view} salesperson={salesperson} />
                )}
            </table>
        </div>
    );
};

export default SummaryTable;
