import React from 'react';
import clsx from 'clsx';
import { formatQty, formatAmount } from '../../utils/sheetFormat';
import { TableHeader, Th, ThLast, CategoryRow } from './ReportParts';
import { ScreenTable } from './ReportStates';

const ProductRow = ({ p }) => {
    const sold = parseFloat(p.sold_qty) || 0;
    return (
        <tr className="hover:bg-gray-50">
            <td className="px-2 py-2 text-sm font-medium text-gray-900 sticky left-0 bg-white z-[1] border-b border-gray-200 text-center">
                <span className="block">{p.productName}</span>
                {p.unit && <span className="block text-xs text-gray-500">{p.unit}</span>}
            </td>
            <td className={clsx(
                'px-4 py-2 text-center text-sm font-bold bg-orange-50 border-b border-gray-200',
                sold < 0 ? 'text-red-600' : 'text-orange-700'
            )}>
                {formatQty(p.sold_qty)}
            </td>
            <td className="px-4 py-2 text-center text-sm font-bold text-gray-700 bg-purple-50 border-b border-gray-200">
                {formatQty(p.price)}
            </td>
            <td className="px-4 py-2 text-center text-sm font-bold text-gray-900 bg-yellow-50 border-b border-gray-200 whitespace-nowrap">
                {formatAmount(p.total_sales)}
            </td>
            <td className="px-4 py-2 text-center text-sm font-bold text-green-700 bg-green-50 border-b border-gray-200 whitespace-nowrap">
                {formatAmount(p.total_profit)}
            </td>
        </tr>
    );
};

const SalespersonTable = ({ grouped }) => (
    <ScreenTable>
        <TableHeader>
            <Th sticky>Product</Th>
            <Th>Sold<br />Qty</Th>
            <Th>Price<br />(₹)</Th>
            <Th>Sales<br />(₹)</Th>
            <ThLast>Profit<br />(₹)</ThLast>
        </TableHeader>
        <tbody className="bg-white">
            {grouped.map(cat => {
                const catSales = cat.products.reduce((s, p) => s + (parseFloat(p.total_sales) || 0), 0);
                const catProfit = cat.products.reduce((s, p) => s + (parseFloat(p.total_profit) || 0), 0);
                return (
                    <React.Fragment key={cat.name}>
                        <CategoryRow
                            name={cat.name}
                            count={cat.products.length}
                            catSales={catSales}
                            catProfit={catProfit}
                            colSpan={5}
                        />
                        {cat.products.map((product, idx) => <ProductRow key={idx} p={product} />)}
                    </React.Fragment>
                );
            })}
        </tbody>
    </ScreenTable>
);

export default SalespersonTable;
