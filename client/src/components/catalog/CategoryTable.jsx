import { Edit2, Archive } from 'lucide-react';

const CategoryTable = ({ categories, onEdit, onDelete }) => (
    <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
        <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-blue-50 border-b border-blue-100">
                <tr>
                    <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Name</th>
                    <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Description</th>
                    <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Products</th>
                    <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Status</th>
                    <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Actions</th>
                </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
                {categories.map((category) => (
                    <tr key={category.id} className="hover:bg-gray-50">
                        <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900 text-center">{category.name}</td>
                        <td className="px-6 py-4 text-sm text-gray-500 text-center">{category.description}</td>
                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 text-center">{category._count?.products || 0}</td>
                        <td className="px-6 py-4 whitespace-nowrap text-center">
                            <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${category.is_active ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>
                                {category.is_active ? 'Active' : 'Archived'}
                            </span>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-center text-sm font-medium">
                            <button onClick={() => onEdit(category)} aria-label={`Edit ${category.name}`} className="text-blue-600 hover:text-blue-900 mr-4">
                                <Edit2 className="w-4 h-4" />
                            </button>
                            {category.is_active && (
                                <button onClick={() => onDelete(category)} aria-label={`Archive ${category.name}`} className="text-red-600 hover:text-red-900">
                                    <Archive className="w-4 h-4" />
                                </button>
                            )}
                        </td>
                    </tr>
                ))}
            </tbody>
        </table>
    </div>
);

export default CategoryTable;
