import { formatRupees } from '../../utils/constants';
import { formatShortDate } from '../../utils/dateUtils';

const TH = 'px-3 md:px-4 py-3 text-xs font-bold text-blue-800 uppercase tracking-wide';

const EntryRow = ({ entry: e, salesperson }) => (
    <tr className="hover:bg-gray-50">
        <td className="px-3 md:px-4 py-3 text-sm whitespace-nowrap">{formatShortDate(e.entry_date)}</td>
        <td className="px-3 md:px-4 py-3 text-sm">
            <div className="font-medium text-gray-900">{e.customer_name}</div>
            {e.customer_mobile && <div className="text-xs text-gray-500">{e.customer_mobile}</div>}
        </td>
        <td className="px-3 md:px-4 py-3 text-sm whitespace-nowrap">
            {e.type === 'PAYMENT' ? 'Recovered' : 'Credit given'}
            {e.payment_mode && <span className="ml-1 text-xs text-gray-500">({e.payment_mode})</span>}
        </td>
        <td className="px-3 md:px-4 py-3 text-sm">
            {e.products?.length > 0 ? (
                <div className="flex flex-wrap gap-1 min-w-[8rem]">
                    {e.products.map((p) => (
                        <span key={p.id} className="px-2 py-0.5 text-xs font-medium rounded-full bg-blue-100 text-blue-800 whitespace-nowrap">
                            {p.name}{p.quantity != null && <span className="font-semibold"> × {p.quantity}{p.unit ? ` ${p.unit}` : ''}</span>}
                        </span>
                    ))}
                </div>
            ) : '—'}
        </td>
        <td className="px-3 md:px-4 py-3 text-sm whitespace-pre-wrap break-words max-w-xs">{e.note || '—'}</td>
        {!salesperson && (
            <td className="px-3 md:px-4 py-3 text-sm whitespace-nowrap">
                {e.created_by_name ? (
                    <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-purple-100 text-purple-800">{e.created_by_name}</span>
                ) : '—'}
            </td>
        )}
        <td className={`px-3 md:px-4 py-3 text-sm font-semibold whitespace-nowrap ${e.type === 'PAYMENT' ? 'text-green-600' : 'text-red-600'}`}>
            {e.type === 'PAYMENT' ? '−' : '+'}{formatRupees(e.amount)}
        </td>
    </tr>
);

const EntriesTable = ({ rows, salesperson }) => (
    <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-x-auto">
        <h3 className="px-4 pt-4 text-sm font-bold text-gray-700">All entries</h3>
        <table className="min-w-full divide-y divide-gray-200 mt-2">
            <thead className="bg-blue-50 border-b border-blue-100">
                <tr>
                    <th className={TH}>Date</th>
                    <th className={TH}>Customer</th>
                    <th className={TH}>Type</th>
                    <th className={TH}>Products</th>
                    <th className={TH}>Note</th>
                    {!salesperson && <th className={TH}>Added by</th>}
                    <th className={TH}>Amount</th>
                </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
                {rows.map((e) => <EntryRow key={e.id} entry={e} salesperson={salesperson} />)}
            </tbody>
        </table>
    </div>
);

export default EntriesTable;
