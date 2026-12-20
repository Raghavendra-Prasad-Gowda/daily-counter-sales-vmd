import React from 'react';
import {
    ChevronDown, ChevronRight, GripVertical
} from 'lucide-react';
import clsx from 'clsx';
import {
    useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

// ---------------------------------------------------------------------------
// SortableCategoryHeader
// ---------------------------------------------------------------------------
const SortableCategoryHeader = ({
    category,
    categoryProducts,
    isCollapsed,
    onToggle,
    completionPercentage,
    filledCount,
    totalCount,
    categoryTotalAmount,
    categoryTotalProfit,
    isAggregated,
    enableDragDrop = false,
    sortableId,
    colSpan = 11        // passed from InventoryForm based on shift/aggregated mode
}) => {
    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging
    } = useSortable({ id: sortableId || category, disabled: !enableDragDrop });

    const style = {
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.5 : 1,
    };

    return (
        <tr
            ref={setNodeRef}
            style={style}
            id={`category-${category}`}
            className={clsx(
                'bg-gray-100 hover:bg-gray-200 scroll-mt-20',
                isDragging && 'ring-2 ring-blue-500'
            )}
        >
            <td
                colSpan={colSpan}
                className="px-4 py-3 text-sm font-bold text-gray-800 uppercase tracking-wide sticky left-0 border-l-4 border-blue-500 bg-gray-100 hover:bg-gray-200 border-b border-gray-200"
            >
                <div className="space-y-2">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                            {enableDragDrop && (
                                <div
                                    {...attributes}
                                    {...listeners}
                                    className="cursor-grab active:cursor-grabbing p-1 hover:bg-gray-300 rounded"
                                    style={{ touchAction: 'none' }}
                                >
                                    <GripVertical className="w-4 h-4 text-gray-500" />
                                </div>
                            )}
                            <button onClick={onToggle} className="p-1">
                                {isCollapsed
                                    ? <ChevronRight className="w-5 h-5 text-blue-600" />
                                    : <ChevronDown className="w-5 h-5 text-blue-600" />}
                            </button>
                            <span>{category}</span>
                            <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full ml-2">
                                {categoryProducts.length} items
                            </span>
                        </div>
                        <div className="flex items-center gap-3">
                            <span className="text-xs bg-yellow-100 text-yellow-800 px-3 py-1 rounded-full font-semibold">
                                Sales: {categoryTotalAmount.toLocaleString('en-IN', { style: 'currency', currency: 'INR' })}
                            </span>
                            {isAggregated && (
                                <span className="text-xs bg-green-100 text-green-800 px-3 py-1 rounded-full font-semibold">
                                    Profit: {categoryTotalProfit.toLocaleString('en-IN', { style: 'currency', currency: 'INR' })}
                                </span>
                            )}
                        </div>
                    </div>
                    {!isAggregated && (
                        <div className="flex items-center gap-3 px-7">
                            <div className="flex-1 bg-gray-200 rounded-full h-2 overflow-hidden">
                                <div
                                    className={clsx(
                                        'h-full transition-all duration-300 rounded-full',
                                        completionPercentage === 100 ? 'bg-green-500' :
                                            completionPercentage >= 50 ? 'bg-blue-500' :
                                                completionPercentage > 0 ? 'bg-yellow-500' : 'bg-gray-300'
                                    )}
                                    style={{ width: `${completionPercentage}%` }}
                                />
                            </div>
                            <span className={clsx(
                                'text-xs font-semibold whitespace-nowrap min-w-[80px]',
                                completionPercentage === 100 ? 'text-green-700' :
                                    completionPercentage >= 50 ? 'text-blue-700' :
                                        completionPercentage > 0 ? 'text-yellow-700' : 'text-gray-500'
                            )}>
                                {filledCount}/{totalCount} filled ({Math.round(completionPercentage)}%)
                            </span>
                        </div>
                    )}
                </div>
            </td>
        </tr>
    );
};

// ---------------------------------------------------------------------------
// SortableProductRow
// Renders either shift-based columns or aggregated columns depending on props.
// ---------------------------------------------------------------------------
const SortableProductRow = ({
    product,
    data,
    openingStock,
    calculateRow,
    handleInputChange,
    isDisabled,
    isAggregated,
    hasRouteReturn = false,   // controls route_return column visibility in shift view
    enableDragDrop = false,
    sortableId
}) => {
    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging
    } = useSortable({ id: sortableId || product.id, disabled: !enableDragDrop });

    const style = {
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.5 : 1,
    };

    const { totalFlow, soldQty, totalCost, sellingPrice, totalProfit } = calculateRow(product.id, data);

    return (
        <tr
            ref={setNodeRef}
            style={style}
            className={clsx('hover:bg-gray-50', isDragging && 'ring-2 ring-blue-500')}
        >
            {/* Product name (sticky) */}
            <td className="px-2 py-2 whitespace-nowrap text-sm font-medium text-gray-900 sticky left-0 bg-white z-[1] text-center border-b border-gray-200">
                <div className="flex items-center gap-2 justify-center">
                    {enableDragDrop && (
                        <div
                            {...attributes}
                            {...listeners}
                            className="cursor-grab active:cursor-grabbing p-1 hover:bg-gray-200 rounded"
                            style={{ touchAction: 'none' }}
                        >
                            <GripVertical className="w-3 h-3 text-gray-400" />
                        </div>
                    )}
                    <div>
                        <span>{product.type || product.name}</span>
                        <span className="block text-xs text-gray-500">{product.unit}</span>
                    </div>
                </div>
            </td>

            {/* Opening Stock */}
            <td className="px-4 py-2 whitespace-nowrap text-sm font-bold text-teal-700 bg-teal-50 text-center border-b border-gray-200">
                {openingStock !== null && openingStock !== undefined
                    ? openingStock.toFixed(2)
                    : <span className="text-gray-300 font-normal">—</span>}
            </td>

            {isAggregated ? (
                // ── Aggregated view: all four stock columns (read-only) ──────────────────
                <>
                    {['stock_5am', 'stock_12pm', 'stock_3pm', 'route_return'].map(field => {
                        const val = parseFloat(data[field]);
                        return (
                            <td key={field} className="px-4 py-2 whitespace-nowrap text-sm text-gray-700 text-center border-b border-gray-200 bg-gray-50">
                                {!isNaN(val) ? val.toFixed(2) : '—'}
                            </td>
                        );
                    })}
                </>
            ) : (
                // ── Shift-based view: single "stock received" column + optional 3PM + returns ──
                <>
                    {/* Stock Received */}
                    <td className="px-2 py-2 whitespace-nowrap text-center border-b border-gray-200">
                        {(() => {
                            const val = parseFloat(data.stock_received);
                            const isNeg = !isNaN(val) && val < 0;
                            return (
                                <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={data.stock_received}
                                    aria-label={`Stock received for ${product.type || product.name}`}
                                    onChange={(e) => handleInputChange(product.id, 'stock_received', e.target.value)}
                                    disabled={isDisabled}
                                    className={clsx(
                                        'w-16 px-1 py-1.5 border rounded-lg focus:ring-2 outline-none text-center transition-all shadow-sm text-sm',
                                        isDisabled ? 'bg-gray-100 text-gray-700 border-none font-bold' : 'border-gray-200 focus:ring-blue-500 focus:border-blue-500',
                                        isNeg && 'border-red-500 bg-red-50 text-red-600 ring-1 ring-red-500'
                                    )}
                                />
                            );
                        })()}
                    </td>

                    {/* 3PM Stock Received (midday shift only — same shifts that have route return) */}
                    {hasRouteReturn && (
                        <td className="px-2 py-2 whitespace-nowrap text-center border-b border-gray-200">
                            {(() => {
                                const val = parseFloat(data.stock_3pm_received);
                                const isNeg = !isNaN(val) && val < 0;
                                return (
                                    <input
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={data.stock_3pm_received ?? ''}
                                        aria-label={`3 PM stock for ${product.type || product.name}`}
                                        onChange={(e) => handleInputChange(product.id, 'stock_3pm_received', e.target.value)}
                                        disabled={isDisabled}
                                        className={clsx(
                                            'w-16 px-1 py-1.5 border rounded-lg focus:ring-2 outline-none text-center transition-all shadow-sm text-sm',
                                            isDisabled ? 'bg-gray-100 text-gray-700 border-none font-bold' : 'border-gray-200 focus:ring-blue-500 focus:border-blue-500',
                                            isNeg && 'border-red-500 bg-red-50 text-red-600 ring-1 ring-red-500'
                                        )}
                                    />
                                );
                            })()}
                        </td>
                    )}

                    {/* Route Returns (midday shift only) */}
                    {hasRouteReturn && (
                        <td className="px-2 py-2 whitespace-nowrap text-center border-b border-gray-200">
                            {(() => {
                                const val = parseFloat(data.route_return);
                                const isNeg = !isNaN(val) && val < 0;
                                return (
                                    <input
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={data.route_return}
                                        aria-label={`Route return for ${product.type || product.name}`}
                                        onChange={(e) => handleInputChange(product.id, 'route_return', e.target.value)}
                                        disabled={isDisabled}
                                        className={clsx(
                                            'w-16 px-1 py-1.5 border rounded-lg focus:ring-2 outline-none text-center transition-all shadow-sm text-sm',
                                            isDisabled ? 'bg-gray-100 text-gray-700 border-none font-bold' : 'border-gray-200 focus:ring-blue-500 focus:border-blue-500',
                                            isNeg && 'border-red-500 bg-red-50 text-red-600 ring-1 ring-red-500'
                                        )}
                                    />
                                );
                            })()}
                        </td>
                    )}
                </>
            )}

            {/* Total Flow */}
            <td className="px-4 py-2 whitespace-nowrap text-sm font-bold text-blue-600 bg-blue-50 text-center border-b border-gray-200">
                {totalFlow.toFixed(2)}
            </td>

            {/* Night Stock */}
            <td className="px-2 py-2 whitespace-nowrap text-center border-b border-gray-200">
                {(() => {
                    const isNeg = parseFloat(data.night_stock) < 0;
                    return (
                        <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={data.night_stock}
                            aria-label={`Stock remaining for ${product.type || product.name}`}
                            onChange={(e) => handleInputChange(product.id, 'night_stock', e.target.value)}
                            disabled={isDisabled}
                            className={clsx(
                                'w-16 px-1 py-1 border rounded focus:ring-1 outline-none text-center text-sm transition-all',
                                isDisabled ? 'bg-gray-100 text-gray-700 border-none font-bold' : 'border-gray-300 focus:ring-blue-500',
                                isNeg && 'border-red-500 bg-red-50 text-red-600 ring-1 ring-red-500'
                            )}
                        />
                    );
                })()}
            </td>

            {/* Sold Qty */}
            <td className={clsx(
                'px-4 py-2 whitespace-nowrap text-sm font-bold bg-orange-50 text-center border-b border-gray-200',
                soldQty < 0 ? 'text-red-600' : 'text-orange-700'
            )}>
                {soldQty.toFixed(2)}
            </td>

            {/* Price */}
            <td className="px-4 py-2 whitespace-nowrap text-sm font-bold text-gray-700 bg-purple-50 text-center border-b border-gray-200">
                {sellingPrice.toFixed(2)}
            </td>

            {/* Sales */}
            <td className="px-4 py-2 whitespace-nowrap text-sm font-bold text-gray-900 bg-yellow-50 text-center border-b border-gray-200">
                {totalCost.toLocaleString('en-IN', { style: 'currency', currency: 'INR' })}
            </td>

            {/* Profit (aggregated only) */}
            {isAggregated && (
                <td className="px-4 py-2 whitespace-nowrap text-sm font-bold text-green-700 bg-green-50 text-center">
                    {totalProfit.toLocaleString('en-IN', { style: 'currency', currency: 'INR' })}
                </td>
            )}
        </tr>
    );
};

export { SortableCategoryHeader, SortableProductRow };
