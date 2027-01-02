import { formatRupees } from '../../utils/constants';

/** The two figures that double as filters, and what all customers owe. */
const SummaryCards = ({ labels, totals, totalOutstanding, totalAdvance, view, onView }) => {
    const isCredit = view === 'credit';
    const isRecovery = view === 'recovery';

    return (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <button type="button" aria-pressed={isCredit} onClick={() => onView(isCredit ? '' : 'credit')}
                className={`text-left bg-white rounded-xl shadow-sm border p-4 md:p-6 hover:bg-red-50/40 ${isCredit ? 'border-red-500 ring-2 ring-red-200' : 'border-gray-200'}`}>
                <p className="text-sm font-medium text-gray-500">{labels.credit}</p>
                <p className="text-2xl md:text-3xl font-extrabold text-red-600 mt-1">{formatRupees(totals.credit_given)}</p>
            </button>
            <button type="button" aria-pressed={isRecovery} onClick={() => onView(isRecovery ? '' : 'recovery')}
                className={`text-left bg-white rounded-xl shadow-sm border p-4 md:p-6 hover:bg-green-50/40 ${isRecovery ? 'border-green-500 ring-2 ring-green-200' : 'border-gray-200'}`}>
                <p className="text-sm font-medium text-gray-500">{labels.recovered}</p>
                <p className="text-2xl md:text-3xl font-extrabold text-green-600 mt-1">{formatRupees(totals.recovered)}</p>
            </button>
            <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 md:p-6">
                <p className="text-sm font-medium text-gray-500">Total outstanding (all customers)</p>
                <p className="text-2xl md:text-3xl font-extrabold text-gray-900 mt-1">{formatRupees(totalOutstanding)}</p>
                {totalAdvance > 0 && <p className="text-sm font-semibold text-purple-600 mt-1">Advance held {formatRupees(totalAdvance)}</p>}
            </div>
        </div>
    );
};

export default SummaryCards;
