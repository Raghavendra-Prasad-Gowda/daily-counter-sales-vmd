import React from 'react';
import { DndContext, closestCenter } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { SortableCategoryHeader, SortableProductRow } from '../SortableComponents';
import { formatShiftTime } from '../../utils/sheetFormat';
import { grandTotals, groupByCategory } from '../../utils/stockMath';

/** The stock sheet: one collapsible block per category and a totals row over every product. */
const StockTable = ({ sheet, sensors, onDragEnd, rowFor, onInputChange, onToggle, isDisabled, enableDragDrop, userShift }) => {
    const { products, inventory, openingStocks, hasRouteReturn, isLastShift, categoryOrder, collapsedCategories } = sheet;
    const groupedProducts = groupByCategory(products);
    // Product + Opening + Received + Total + Remaining + Sold + Price + Sales; midday adds 3PM and Returns.
    const colCount = 8 + (hasRouteReturn ? 2 : 0);
    const totals = grandTotals(products, inventory, openingStocks, rowFor);
    const shiftTimeLabel = userShift ? formatShiftTime(userShift.login_time) : '';

    return (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <div className="overflow-x-auto overflow-y-auto max-h-[70vh] bg-white rounded-xl shadow-sm border border-gray-200">
                <table className="min-w-full text-sm border-separate border-spacing-0">
                    <thead className="sticky top-0 z-10">
                        <tr>
                            <th className="px-2 py-2 text-center font-bold text-blue-800 bg-blue-50 w-36 text-xs uppercase tracking-wide sticky left-0 z-30 border-b-2 border-r border-blue-200">
                                Product
                            </th>
                            <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                Opening<br />Stock
                            </th>
                            <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                {isLastShift ? '5PM Stock' : (shiftTimeLabel ? `${shiftTimeLabel} Stock` : 'Stock')}<br />Received
                            </th>
                            {hasRouteReturn && (
                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                    3PM Stock<br />Received
                                </th>
                            )}
                            {hasRouteReturn && (
                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                    Route Returns
                                </th>
                            )}
                            <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                Total
                            </th>
                            <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                {isLastShift
                                    ? <>Night<br />Stock</>
                                    : hasRouteReturn
                                        ? <>Midday Stock<br />Remaining</>
                                        : <>Morning Shift<br />Stock Remaining</>}
                            </th>
                            <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                Sold Qty
                            </th>
                            <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                Price<br />(₹)
                            </th>
                            <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 w-24 text-xs uppercase tracking-wide border-b-2 border-blue-200">
                                Sales<br />(₹)
                            </th>
                        </tr>
                    </thead>
                    <tbody className="bg-white">
                        <SortableContext items={categoryOrder.map(c => `cat-${c}`)} strategy={verticalListSortingStrategy}>
                            {categoryOrder.map(category => {
                                const categoryData = groupedProducts[category];
                                if (!categoryData) return null;
                                const categoryProducts = categoryData.products;
                                const isCollapsed = collapsedCategories[category];

                                let catAmount = 0, filledCount = 0;
                                categoryProducts.forEach(product => {
                                    const data = inventory[product.id] || {};
                                    const { totalCost } = rowFor(product.id, data);
                                    catAmount += totalCost;
                                    if (Object.values(data).some(v => parseFloat(v) > 0)) filledCount++;
                                });

                                return (
                                    <React.Fragment key={category}>
                                        <SortableCategoryHeader
                                            category={category}
                                            categoryProducts={categoryProducts}
                                            isCollapsed={isCollapsed}
                                            onToggle={() => onToggle(category)}
                                            completionPercentage={categoryProducts.length > 0 ? (filledCount / categoryProducts.length) * 100 : 0}
                                            filledCount={filledCount}
                                            totalCount={categoryProducts.length}
                                            categoryTotalAmount={catAmount}
                                            enableDragDrop={enableDragDrop}
                                            sortableId={`cat-${category}`}
                                            colSpan={colCount}
                                        />
                                        {!isCollapsed && (
                                            <SortableContext items={categoryProducts.map(p => `prod-${p.id}`)} strategy={verticalListSortingStrategy}>
                                                {categoryProducts.map(product => {
                                                    const data = inventory[product.id] || {};
                                                    return (
                                                        <SortableProductRow
                                                            key={product.id}
                                                            product={product}
                                                            sortableId={`prod-${product.id}`}
                                                            data={data}
                                                            openingStock={openingStocks[product.id] ?? null}
                                                            calculateRow={rowFor}
                                                            handleInputChange={onInputChange}
                                                            isDisabled={isDisabled}
                                                            hasRouteReturn={hasRouteReturn}
                                                            enableDragDrop={enableDragDrop}
                                                        />
                                                    );
                                                })}
                                            </SortableContext>
                                        )}
                                    </React.Fragment>
                                );
                            })}
                        </SortableContext>

                        {/* Grand Total Footer Row */}
                        {products.length > 0 && (
                            <tr className="bg-blue-800 border-t-2 border-blue-400">
                                <td className="px-2 py-2.5 text-center text-xs font-extrabold text-white uppercase tracking-widest sticky left-0 bg-blue-800 z-[1]">
                                    TOTALS
                                </td>
                                <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-100">
                                    {totals.opening.toFixed(2)}
                                </td>
                                <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-100">
                                    {totals.received.toFixed(2)}
                                </td>
                                {hasRouteReturn && (
                                    <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-100">
                                        {totals.received3pm.toFixed(2)}
                                    </td>
                                )}
                                {hasRouteReturn && (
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
                                    {totals.sales.toLocaleString('en-IN', { style: 'currency', currency: 'INR' })}
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>
        </DndContext>
    );
};

export default StockTable;
