import clsx from 'clsx';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { formatQty, formatAmount, formatShiftTime } from '../../utils/sheetFormat';
import { soldIn, salesIn, shiftTotals } from '../../utils/breakdownMath';

const HeadRow = ({ shift }) => {
    const timeLabel = shift.is_last_shift ? '5PM' : formatShiftTime(shift.login_time);
    return (
        <thead className="sticky top-0 z-10">
            <tr>
                <th className="px-2 py-2 text-center font-bold text-blue-800 bg-blue-50 w-36 text-xs uppercase tracking-wide sticky left-0 z-30 border-b-2 border-r border-blue-200">Product</th>
                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">Opening<br />Stock</th>
                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                    {timeLabel ? `${timeLabel} Stock` : 'Stock'}<br />Received
                </th>
                {shift.has_route_return && (
                    <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">3PM Stock<br />Received</th>
                )}
                {shift.has_route_return && (
                    <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">Route<br />Returns</th>
                )}
                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">Total</th>
                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                    {shift.is_last_shift
                        ? <>Night<br />Stock</>
                        : shift.has_route_return
                            ? <>Midday Stock<br />Remaining</>
                            : <>Morning Shift<br />Stock Remaining</>}
                </th>
                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">Sold<br />Qty</th>
                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">Price<br />(₹)</th>
                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 w-24 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">Sales<br />(₹)</th>
                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 w-24 text-xs uppercase tracking-wide border-b-2 border-blue-200">Profit<br />(₹)</th>
            </tr>
        </thead>
    );
};

const ProductRow = ({ shift, shiftIdx, product }) => {
    const sd = product.shifts?.[shiftIdx];
    const sold = soldIn(product, shiftIdx);
    return (
        <tr className="hover:bg-gray-50">
            <td className="px-2 py-2 text-sm font-medium text-gray-900 sticky left-0 bg-white z-[1] border-b border-gray-200 text-center">
                <span className="block">{product.product_name}</span>
                {product.unit && <span className="block text-xs text-gray-500">{product.unit}</span>}
            </td>
            <td className="px-4 py-2 text-center text-sm font-bold text-teal-700 bg-teal-50 border-b border-gray-200">{formatQty(sd?.opening)}</td>
            <td className="px-4 py-2 text-center text-sm text-gray-700 border-b border-gray-200">{formatQty(sd?.intake)}</td>
            {shift.has_route_return && (
                <td className="px-4 py-2 text-center text-sm text-gray-700 border-b border-gray-200">{formatQty(sd?.intake_3pm)}</td>
            )}
            {shift.has_route_return && (
                <td className="px-4 py-2 text-center text-sm text-gray-700 border-b border-gray-200">{formatQty(sd?.route_return)}</td>
            )}
            <td className="px-4 py-2 text-center text-sm font-bold text-blue-600 bg-blue-50 border-b border-gray-200">{formatQty(sd?.total_flow)}</td>
            <td className="px-4 py-2 text-center text-sm text-gray-600 border-b border-gray-200">{formatQty(sd?.night_stock)}</td>
            <td className={clsx('px-4 py-2 text-center text-sm font-bold bg-orange-50 border-b border-gray-200', sold.qty < 0 ? 'text-red-600' : 'text-orange-700')}>{formatQty(sd?.sold_qty)}</td>
            <td className="px-4 py-2 text-center text-sm font-bold text-gray-700 bg-purple-50 border-b border-gray-200">{formatQty(product.selling_price)}</td>
            <td className="px-4 py-2 text-center text-sm font-bold text-gray-900 bg-yellow-50 border-b border-gray-200 whitespace-nowrap">{formatAmount(sold.sales)}</td>
            <td className="px-4 py-2 text-center text-sm font-bold text-green-700 bg-green-50 border-b border-gray-200 whitespace-nowrap">{formatAmount(sold.profit)}</td>
        </tr>
    );
};

const CategoryBlock = ({ shift, shiftIdx, catName, catData, collapsed, onToggle }) => {
    const totals = salesIn(catData.products, shiftIdx);
    // +1 for the Profit column, +2 for the route return columns
    const colCount = 10 + (shift.has_route_return ? 2 : 0);
    return (
        <>
            <tr className="bg-gray-100 hover:bg-gray-200">
                <td colSpan={colCount} className="px-4 py-3 text-sm font-bold text-gray-800 uppercase tracking-wide sticky left-0 border-l-4 border-blue-500 bg-gray-100 hover:bg-gray-200 border-b border-gray-200">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                            <button onClick={() => onToggle()} className="p-1">
                                {collapsed ? <ChevronRight className="w-5 h-5 text-blue-600" /> : <ChevronDown className="w-5 h-5 text-blue-600" />}
                            </button>
                            <span>{catName}</span>
                            <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full font-normal normal-case ml-1">{catData.products.length} items</span>
                        </div>
                        <div className="flex gap-2">
                            <span className="text-xs bg-yellow-100 text-yellow-800 px-3 py-1 rounded-full font-semibold normal-case">Sales: {formatAmount(totals.sales)}</span>
                            <span className="text-xs bg-green-100 text-green-800 px-3 py-1 rounded-full font-semibold normal-case">Profit: {formatAmount(totals.profit)}</span>
                        </div>
                    </div>
                </td>
            </tr>
            {!collapsed && catData.products.map(product => (
                <ProductRow key={`${shiftIdx}-${product.product_id}`} shift={shift} shiftIdx={shiftIdx} product={product} />
            ))}
        </>
    );
};

const TotalsRow = ({ shift, shiftIdx, products }) => {
    const totals = shiftTotals(products, shiftIdx);
    const money = salesIn(products, shiftIdx);
    return (
        <tr className="bg-blue-800 border-t-2 border-blue-400">
            <td className="px-2 py-2.5 text-center text-xs font-extrabold text-white uppercase tracking-widest sticky left-0 bg-blue-800 z-[1]">
                TOTALS
            </td>
            <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-100">
                {totals.opening.toFixed(2)}
            </td>
            <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-100">
                {totals.intake.toFixed(2)}
            </td>
            {shift.has_route_return && (
                <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-100">
                    {totals.intake3pm.toFixed(2)}
                </td>
            )}
            {shift.has_route_return && (
                <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-100">
                    {totals.routeReturn.toFixed(2)}
                </td>
            )}
            <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-200">
                {totals.flow.toFixed(2)}
            </td>
            <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-100">
                {totals.nightStock.toFixed(2)}
            </td>
            <td className="px-4 py-2.5 text-center text-xs font-bold text-orange-300">
                {totals.soldQty.toFixed(2)}
            </td>
            <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-300">
                —
            </td>
            <td className="px-4 py-2.5 text-center text-xs font-bold text-yellow-300 whitespace-nowrap">
                {formatAmount(money.sales)}
            </td>
            <td className="px-4 py-2.5 text-center text-xs font-bold text-green-300 whitespace-nowrap">
                {formatAmount(money.profit)}
            </td>
        </tr>
    );
};

const ShiftTable = ({ shift, shiftIdx, products, categories, isCollapsed, onToggle }) => (
    <div className="overflow-x-auto overflow-y-auto max-h-[60vh]">
        <table className="min-w-full text-sm border-separate border-spacing-0">
            <HeadRow shift={shift} />
            <tbody className="bg-white">
                {categories.map(([catName, catData], catIdx) => (
                    <CategoryBlock key={catName} shift={shift} shiftIdx={shiftIdx} catName={catName} catData={catData}
                        collapsed={isCollapsed(catName, catIdx)} onToggle={() => onToggle(catName, catIdx)} />
                ))}

                {/* Per-shift Grand Total Footer Row */}
                {products.length > 0 && <TotalsRow shift={shift} shiftIdx={shiftIdx} products={products} />}
            </tbody>
        </table>
    </div>
);

export default ShiftTable;
