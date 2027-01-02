import { formatAmount } from '../../utils/sheetFormat';
import { salesIn } from '../../utils/breakdownMath';

/** The day's sales per shift, with total sales and profit. */
const DaySummary = ({ userName, shiftEntries, products, totalSales, totalProfit }) => (
    <div className="bg-gradient-to-r from-blue-700 to-blue-600 rounded-2xl p-6 text-white">
        <h3 className="text-base font-bold mb-4 uppercase tracking-wide">
            {userName ? `${userName} — ` : ''}Day Grand Total
        </h3>
        {/* Row 1: Sales Person Figures */}
        <div className="flex flex-wrap gap-3 md:gap-4 mb-4">
            {shiftEntries.map(([shift, shiftIdx]) => {
                const shiftSales = salesIn(products, shiftIdx).sales;
                return (
                    <div key={shift.shift_id} className="bg-white/20 rounded-xl px-4 py-3 md:px-5 min-w-[140px] md:min-w-[150px]">
                        <p className="text-sm text-blue-100 font-medium">{shift.shift_name}</p>
                        <p className="text-xs text-blue-200 mb-1">{shift.user_names?.join(', ') || '—'}</p>
                        <p className="text-xl font-bold">{formatAmount(shiftSales)}</p>
                    </div>
                );
            })}
        </div>
        {/* Row 2: Total Sales and Profit */}
        <div className="flex flex-wrap gap-3 md:gap-4 pt-4 border-t border-white/20">
            <div className="bg-yellow-500 rounded-xl px-4 py-3 md:px-5 min-w-[140px] md:min-w-[150px]">
                <p className="text-sm text-yellow-100 font-medium">Total Sales</p>
                <p className="text-xl font-bold">{formatAmount(totalSales)}</p>
            </div>
            <div className="bg-green-600 rounded-xl px-4 py-3 md:px-5 min-w-[140px] md:min-w-[150px]">
                <p className="text-sm text-green-100 font-medium">Total Profit</p>
                <p className="text-xl font-bold">{formatAmount(totalProfit)}</p>
            </div>
        </div>
    </div>
);

export default DaySummary;
