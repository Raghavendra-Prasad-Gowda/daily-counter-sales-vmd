import React from 'react';
import { Edit2, Trash2 } from 'lucide-react';
import { formatShortDate } from '../../utils/dateUtils';
import { formatAmount } from '../../utils/sheetFormat';

const RateRow = ({ rate, isAdmin, onEdit, onDelete }) => (
    <tr className="hover:bg-gray-50">
        <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900 text-center">{rate.product.name || 'Unknown Product'}</td>
        {isAdmin && <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 text-center">{formatAmount(rate.purchase_price)}</td>}
        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 text-center">{formatAmount(rate.selling_price)}</td>
        {isAdmin && <td className="px-6 py-4 whitespace-nowrap text-sm text-green-600 font-medium text-center">{formatAmount(rate.profit || 0)}</td>}
        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 text-center">
            {formatShortDate(rate.effective_date)}
            {rate.is_scheduled && <span className="ml-2 px-2 py-0.5 text-xs font-semibold rounded-full bg-amber-100 text-amber-800">Scheduled</span>}
        </td>
        {isAdmin && (
            <td className="px-6 py-4 whitespace-nowrap text-center text-sm font-medium">
                <button onClick={() => onEdit(rate)} aria-label={`Edit rate for ${rate.product.name}`} className="text-blue-600 hover:text-blue-900">
                    <Edit2 className="w-4 h-4" />
                </button>
                <button onClick={() => onDelete(rate)} aria-label={`Delete rate for ${rate.product.name}`} className="text-red-600 hover:text-red-900 ml-4">
                    <Trash2 className="w-4 h-4" />
                </button>
            </td>
        )}
    </tr>
);

const RateTable = ({ groups, isAdmin, onEdit, onDelete }) => (
    <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
        <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-blue-50 border-b border-blue-100">
                <tr>
                    <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Product</th>
                    {isAdmin && <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Purchase Price</th>}
                    <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Selling Price</th>
                    {isAdmin && <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Profit</th>}
                    <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Effective Date</th>
                    {isAdmin && <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Actions</th>}
                </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
                {groups.map(([category, categoryRates]) => (
                    <React.Fragment key={category}>
                        <tr className="bg-gray-100 border-l-4 border-blue-500">
                            <td colSpan={isAdmin ? 6 : 3} className="group-label px-6 py-2 text-sm font-bold text-gray-800 uppercase tracking-wide">
                                {category}
                            </td>
                        </tr>
                        {/* a rate whose product is gone is skipped */}
                        {categoryRates.filter(rate => rate.product).map((rate) => (
                            <RateRow key={rate.id} rate={rate} isAdmin={isAdmin} onEdit={onEdit} onDelete={onDelete} />
                        ))}
                    </React.Fragment>
                ))}
            </tbody>
        </table>
    </div>
);

export default RateTable;
