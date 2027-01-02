import clsx from 'clsx';
import { ChevronDown, ChevronRight, ChevronsDown, ChevronsUp } from 'lucide-react';
import { formatQty, formatAmount } from '../../utils/sheetFormat';

// Product + Total Stock Received + Sold + Remaining + Price + Sales + Profit
const COLUMNS = 7;

const HeadRow = () => (
    <thead className="sticky top-0 z-10">
        <tr>
            <th className="px-2 py-2 text-center font-bold text-blue-800 bg-blue-50 w-36 text-xs uppercase tracking-wide sticky left-0 z-30 border-b-2 border-r border-blue-200">
                Product
            </th>
            <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                Total Stock<br />Received
            </th>
            <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                Sold<br />Qty
            </th>
            <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                Remaining<br />Stock
            </th>
            <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                Price<br />(₹)
            </th>
            <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 w-24 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                Sales<br />(₹)
            </th>
            <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 w-24 text-xs uppercase tracking-wide border-b-2 border-blue-200">
                Profit<br />(₹)
            </th>
        </tr>
    </thead>
);

const ProductRow = ({ product, allFinalized }) => {
    const sold = parseFloat(product.total_sold) || 0;
    return (
        <tr className="hover:bg-gray-50">
            <td className="px-2 py-2 text-sm font-medium text-gray-900 sticky left-0 bg-white z-[1] text-center border-b border-gray-200">
                <span className="block">{product.product_name}</span>
                {product.unit && <span className="block text-xs text-gray-500">{product.unit}</span>}
            </td>
            <td className="px-4 py-2 text-center text-sm text-gray-700 border-b border-gray-200">
                {formatQty(
                    (parseFloat(product.day_opening) || 0) +
                    (parseFloat(product.total_intake) || 0) +
                    (parseFloat(product.total_route_return) || 0)
                )}
            </td>
            <td className={clsx(
                'px-4 py-2 text-center text-sm font-bold bg-orange-50 border-b border-gray-200',
                sold < 0 ? 'text-red-600' : 'text-orange-700'
            )}>
                {formatQty(product.total_sold)}
            </td>
            <td className="px-4 py-2 text-center text-sm font-bold border-b border-gray-200">
                {allFinalized
                    ? <span className="text-teal-700 bg-teal-50 px-2 py-0.5 rounded">{formatQty(product.final_night_stock)}</span>
                    : <span className="text-amber-600 bg-amber-50 px-2 py-0.5 rounded text-xs">Pending</span>
                }
            </td>
            <td className="px-4 py-2 text-center text-sm font-bold text-gray-700 bg-purple-50 border-b border-gray-200">
                {formatQty(product.selling_price)}
            </td>
            <td className="px-4 py-2 text-center text-sm font-bold text-gray-900 bg-yellow-50 border-b border-gray-200 whitespace-nowrap">
                {formatAmount(product.total_sales)}
            </td>
            <td className="px-4 py-2 text-center text-sm font-bold text-green-700 bg-green-50 border-b border-gray-200 whitespace-nowrap">
                {formatAmount(product.total_profit)}
            </td>
        </tr>
    );
};

const CategoryBlock = ({ catName, catData, collapsed, onToggle, allFinalized }) => (
    <>
        {/* Category header row */}
        <tr className="bg-gray-100 hover:bg-gray-200 scroll-mt-20">
            <td
                colSpan={COLUMNS}
                className="px-4 py-3 text-sm font-bold text-gray-800 uppercase tracking-wide sticky left-0 border-l-4 border-blue-500 bg-gray-100 hover:bg-gray-200 border-b border-gray-200"
            >
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        <button onClick={onToggle} className="p-1">
                            {collapsed
                                ? <ChevronRight className="w-5 h-5 text-blue-600" />
                                : <ChevronDown className="w-5 h-5 text-blue-600" />}
                        </button>
                        <span>{catName}</span>
                        <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full font-normal normal-case ml-1">
                            {catData.products.length} items
                        </span>
                    </div>
                    <div className="flex gap-3">
                        <span className="text-xs bg-yellow-100 text-yellow-800 px-3 py-1 rounded-full font-semibold normal-case">
                            Sales: {formatAmount(catData.sales)}
                        </span>
                        <span className="text-xs bg-green-100 text-green-800 px-3 py-1 rounded-full font-semibold normal-case">
                            Profit: {formatAmount(catData.profit)}
                        </span>
                    </div>
                </div>
            </td>
        </tr>

        {/* Product rows — only when not collapsed */}
        {!collapsed && catData.products.map((product) => (
            <ProductRow key={product.product_id} product={product} allFinalized={allFinalized} />
        ))}
    </>
);

/** Grand Total Footer Row */
const TotalsRow = ({ totals, allFinalized }) => (
    <tr className="bg-blue-800 border-t-2 border-blue-400">
        <td className="px-2 py-2.5 text-center text-xs font-extrabold text-white uppercase tracking-widest sticky left-0 bg-blue-800 z-[1]">
            TOTALS
        </td>
        <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-100">
            {totals.received.toFixed(2)}
        </td>
        <td className="px-4 py-2.5 text-center text-xs font-bold text-orange-300">
            {totals.sold.toFixed(2)}
        </td>
        <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-100">
            {allFinalized
                ? totals.remaining.toFixed(2)
                : <span className="text-amber-400 text-xs">Pending</span>
            }
        </td>
        <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-300">
            —
        </td>
        <td className="px-4 py-2.5 text-center text-xs font-bold text-yellow-300 whitespace-nowrap">
            {formatAmount(totals.sales)}
        </td>
        <td className="px-4 py-2.5 text-center text-xs font-bold text-green-300 whitespace-nowrap">
            {formatAmount(totals.profit)}
        </td>
    </tr>
);

const SummaryTable = ({ categories, collapsed, onToggle, onExpandAll, onCollapseAll, allFinalized, totals }) => (
    <>
        {/* Expand / Collapse toolbar — matches salesperson view */}
        <div className="flex gap-2 p-3 border-b border-gray-200 bg-gray-50">
            <button
                onClick={onExpandAll}
                className="flex items-center gap-2 px-4 py-2 md:py-2.5 bg-white text-gray-700 hover:bg-gray-100 rounded-lg text-sm font-medium border border-gray-200 touch-manipulation min-h-[44px]"
            >
                <ChevronsDown className="w-4 h-4" /> Expand All
            </button>
            <button
                onClick={onCollapseAll}
                className="flex items-center gap-2 px-4 py-2 md:py-2.5 bg-white text-gray-700 hover:bg-gray-100 rounded-lg text-sm font-medium border border-gray-200 touch-manipulation min-h-[44px]"
            >
                <ChevronsUp className="w-4 h-4" /> Collapse All
            </button>
        </div>

        <div className="overflow-x-auto overflow-y-auto max-h-[70vh]">
            <table className="min-w-full text-sm border-separate border-spacing-0">
                <HeadRow />

                <tbody className="bg-white">
                    {categories.map(([catName, catData]) => (
                        <CategoryBlock key={catName} catName={catName} catData={catData} collapsed={collapsed[catName]}
                            onToggle={() => onToggle(catName)} allFinalized={allFinalized} />
                    ))}

                    <TotalsRow totals={totals} allFinalized={allFinalized} />
                </tbody>
            </table>
        </div>
    </>
);

export default SummaryTable;
