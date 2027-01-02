import { ChevronRight } from 'lucide-react';
import { formatRupees } from '../../utils/constants';
import { balanceOf, signedRupees, balanceTone, percentRecovered } from '../../utils/creditReportMath';

const TH = 'px-3 md:px-4 py-3 text-xs font-bold text-blue-800 uppercase tracking-wide';

const NUM = 'px-3 md:px-4 py-3 text-sm whitespace-nowrap';

// How much of the credit came back, as a bar (full at 100% and beyond).
const RecoveredBar = ({ row }) => (
    <svg aria-hidden="true" viewBox="0 0 100 6" preserveAspectRatio="none" className="block mx-auto mt-1 h-1.5 w-16 md:w-24 rounded-full bg-gray-200">
        <rect height="6" width={row.credit_given > 0 ? Math.min((row.recovered / row.credit_given) * 100, 100) : 0} className="fill-green-500" />
    </svg>
);

const AmountCells = ({ row }) => (
    <>
        <td className={`${NUM} font-semibold text-red-600`}>{formatRupees(row.credit_given)}</td>
        <td className={`${NUM} font-semibold text-green-600`}>{formatRupees(row.recovered)}</td>
        <td className={NUM}>
            <span className="font-semibold">{percentRecovered(row)}</span>
            <RecoveredBar row={row} />
        </td>
        <td className={`${NUM} font-semibold ${balanceTone(balanceOf(row))}`}>{signedRupees(balanceOf(row))}</td>
    </>
);

/** Credit and recovery per salesperson, with the total. Tap a name to filter. */
const PeopleTable = ({ people, totals, range, onPick }) => (
    <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-x-auto">
        <div className="bg-gradient-to-r from-blue-600 to-indigo-600 p-4 md:p-5 text-white">
            <h3 className="text-xl md:text-2xl font-extrabold">Everyone</h3>
            <p className="text-sm text-blue-100">
                {range}
                {' · '}tap a name to see only their entries
            </p>
        </div>
        <table aria-label="Credit by salesperson" className="min-w-full divide-y divide-gray-200">
            <thead className="bg-blue-50 border-b border-blue-100">
                <tr>
                    <th className={TH}>Salesperson</th>
                    <th className={TH}>Credit given</th>
                    <th className={TH}>Recovered</th>
                    <th className={TH}>Recovered %</th>
                    <th className={TH}>Balance</th>
                </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
                {people.map((p) => (
                    <tr key={p.user_id} className="hover:bg-gray-50">
                        <td className="px-3 md:px-4 py-3 text-sm">
                            <button type="button" onClick={() => onPick(String(p.user_id))}
                                className="min-h-[44px] flex items-center gap-3 font-semibold text-gray-900 hover:text-blue-700 text-left">
                                <span aria-hidden="true" className="w-9 h-9 shrink-0 flex items-center justify-center rounded-full bg-indigo-100 text-indigo-700 font-extrabold uppercase">{p.name.charAt(0)}</span>
                                <span className="capitalize">{p.name}</span>
                                <ChevronRight aria-hidden="true" className="w-4 h-4 text-gray-400" />
                            </button>
                        </td>
                        <AmountCells row={p} />
                    </tr>
                ))}
            </tbody>
            <tfoot className="bg-indigo-50 border-t-2 border-indigo-200 font-bold">
                <tr>
                    <th scope="row" className="px-3 md:px-4 py-3 text-sm">Total</th>
                    <AmountCells row={totals} />
                </tr>
            </tfoot>
        </table>
    </div>
);

export default PeopleTable;
