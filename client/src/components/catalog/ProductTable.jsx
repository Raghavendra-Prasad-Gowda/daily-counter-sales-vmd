import React from 'react';
import { Edit2, Archive } from 'lucide-react';

const ProductRow = ({ product, onEdit, onDelete }) => (
    <tr className="hover:bg-gray-50">
        <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900 text-center">{product.name}</td>
        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 text-center">{product.category?.name || '-'}</td>
        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 text-center">{product.type}</td>
        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 text-center">{product.unit}</td>
        <td className="px-6 py-4 whitespace-nowrap text-center">
            <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${product.is_active ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
                }`}>
                {product.is_active ? 'Active' : 'Archived'}
            </span>
        </td>
        <td className="px-6 py-4 whitespace-nowrap text-center text-sm font-medium">
            <button onClick={() => onEdit(product)} aria-label={`Edit ${product.name}`} className="text-blue-600 hover:text-blue-900 mr-4">
                <Edit2 className="w-4 h-4" />
            </button>
            {product.is_active && (
                <button onClick={() => onDelete(product)} aria-label={`Archive ${product.name}`} className="text-red-600 hover:text-red-900">
                    <Archive className="w-4 h-4" />
                </button>
            )}
        </td>
    </tr>
);

const ProductTable = ({ groups, onEdit, onDelete }) => (
    <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
        <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-blue-50 border-b border-blue-100">
                <tr>
                    <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Name</th>
                    <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Category</th>
                    <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Type</th>
                    <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Unit</th>
                    <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Status</th>
                    <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Actions</th>
                </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
                {groups.map(([category, categoryProducts]) => (
                    <React.Fragment key={category}>
                        <tr className="bg-gray-100 border-l-4 border-blue-500">
                            <td colSpan={6} className="group-label px-6 py-2 text-sm font-bold text-gray-800 uppercase tracking-wide">
                                {category}
                            </td>
                        </tr>
                        {categoryProducts.map((product) => (
                            <ProductRow key={product.id} product={product} onEdit={onEdit} onDelete={onDelete} />
                        ))}
                    </React.Fragment>
                ))}
            </tbody>
        </table>
    </div>
);

export default ProductTable;
