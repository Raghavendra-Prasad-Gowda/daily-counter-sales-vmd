import { formatRupees } from '../../utils/constants';
import { balanceOf, signedRupees, balanceTone } from '../../utils/creditReportMath';

const Card = ({ label, value, tone = 'text-gray-900' }) => (
    <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 md:p-5">
        <p className="text-sm font-medium text-gray-500">{label}</p>
        <p className={`text-2xl md:text-3xl font-extrabold mt-1 ${tone}`}>{value}</p>
    </div>
);

const TotalCards = ({ totals }) => (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card label="Credit given" value={formatRupees(totals.credit_given)} tone="text-red-600" />
        <Card label="Recovered" value={formatRupees(totals.recovered)} tone="text-green-600" />
        <Card label="Balance" value={signedRupees(balanceOf(totals))} tone={balanceTone(balanceOf(totals))} />
    </div>
);

export default TotalCards;
