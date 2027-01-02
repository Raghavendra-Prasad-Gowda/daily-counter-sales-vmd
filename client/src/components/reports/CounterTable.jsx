import React from 'react';
import clsx from 'clsx';
import { formatQty, formatAmount } from '../../utils/sheetFormat';
import { TableHeader, Th, ThLast, CategoryRow } from './ReportParts';
import { ScreenTable } from './ReportStates';

const ProductRow = ({ item, isSingleDay }) => {
    const sold = parseFloat(item.sold_qty) || 0;
    return (
        <tr className="hover:bg-gray-50">
            <td className="px-2 py-2 text-sm font-medium text-gray-900 sticky left-0 bg-white z-[1] border-b border-gray-200 text-center">
                <span className="block">{item.productType || item.productName}</span>
                {item.unit && <span className="block text-xs text-gray-500">{item.unit}</span>}
            </td>
            <td className="px-4 py-2 text-center text-sm text-gray-700 border-b border-gray-200">
                {formatQty(item.total_flow)}
            </td>
            <td className={clsx(
                'px-4 py-2 text-center text-sm font-bold bg-orange-50 border-b border-gray-200',
                sold < 0 ? 'text-red-600' : 'text-orange-700'
            )}>
                {formatQty(item.sold_qty)}
            </td>
            {isSingleDay && (
                <td className="px-4 py-2 text-center text-sm font-bold text-teal-700 bg-teal-50 border-b border-gray-200">
                    {formatQty(item.night_stock)}
                </td>
            )}
            <td className="px-4 py-2 text-center text-sm font-bold text-gray-700 bg-purple-50 border-b border-gray-200">
                {formatQty(item.price)}
            </td>
            <td className="px-4 py-2 text-center text-sm font-bold text-gray-900 bg-yellow-50 border-b border-gray-200 whitespace-nowrap">
                {formatAmount(item.total_sales)}
            </td>
            <td className="px-4 py-2 text-center text-sm font-bold text-green-700 bg-green-50 border-b border-gray-200 whitespace-nowrap">
                {formatAmount(item.total_profit)}
            </td>
        </tr>
    );
};

const CounterTable = ({ grouped, isSingleDay }) => (
    <ScreenTable>
        <TableHeader>
            <Th sticky>Product</Th>
            <Th>Total Stock<br />Received</Th>
            <Th>Sold<br />Qty</Th>
            {isSingleDay && <Th>Remaining<br />Stock</Th>}
            <Th>Price<br />(₹)</Th>
            <Th>Sales<br />(₹)</Th>
            <ThLast>Profit<br />(₹)</ThLast>
        </TableHeader>
        <tbody className="bg-white">
            {grouped.map(cat => {
                const catSales = cat.items.reduce((s, i) => s + (parseFloat(i.total_sales) || 0), 0);
                const catProfit = cat.items.reduce((s, i) => s + (parseFloat(i.total_profit) || 0), 0);
                return (
                    <React.Fragment key={cat.name}>
                        <CategoryRow
                            name={cat.name}
                            count={cat.items.length}
                            catSales={catSales}
                            catProfit={catProfit}
                            colSpan={isSingleDay ? 7 : 6}
                        />
                        {cat.items.map((item, idx) => <ProductRow key={idx} item={item} isSingleDay={isSingleDay} />)}
                    </React.Fragment>
                );
            })}
        </tbody>
    </ScreenTable>
);

export default CounterTable;
