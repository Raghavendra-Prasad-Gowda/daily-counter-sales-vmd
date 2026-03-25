import React, { useState, useEffect } from 'react';
import api from '../api/axios';
import { Plus, Edit2, Archive, Search, ChevronLeft, ChevronRight } from 'lucide-react';
import Notification from '../components/Notification';
import ConfirmationModal from '../components/ConfirmationModal';

const Products = () => {
    const [products, setProducts] = useState([]);
    const [categories, setCategories] = useState([]);
    const [loading, setLoading] = useState(true);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingProduct, setEditingProduct] = useState(null);
    const [notification, setNotification] = useState(null);
    const [confirmation, setConfirmation] = useState({ isOpen: false });
    const [submitting, setSubmitting] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const [currentPage, setCurrentPage] = useState(1);
    const itemsPerPage = 10;
    const [formData, setFormData] = useState({
        name: '',
        category_id: '',
        type: '',
        unit: 'Liters'
    });

    const fetchProducts = async () => {
        try {
            const res = await api.get('/api/products');
            setProducts(res.data);
        } catch (error) {
            console.error(error);
            setNotification({ type: 'error', message: 'Failed to load products. Please refresh.' });
        } finally {
            setLoading(false);
        }
    };

    const fetchCategories = async () => {
        try {
            const res = await api.get('/api/categories');
            setCategories(res.data.filter(c => c.is_active));
        } catch (error) {
            console.error(error);
            setNotification({ type: 'error', message: 'Failed to load categories.' });
        }
    };

    useEffect(() => {
        const controller = new AbortController();
        const signal = controller.signal;

        Promise.all([
            api.get('/api/products', { signal }),
            api.get('/api/categories', { signal })
        ])
            .then(([productsRes, categoriesRes]) => {
                setProducts(productsRes.data);
                setCategories(categoriesRes.data.filter(c => c.is_active));
            })
            .catch(error => {
                if (error.name !== 'CanceledError') {
                    console.error(error);
                    setNotification({ type: 'error', message: 'Failed to load data. Please refresh.' });
                }
            })
            .finally(() => setLoading(false));

        return () => controller.abort();
    }, []);

    // Reset to page 1 when search changes
    useEffect(() => {
        setCurrentPage(1);
    }, [searchTerm]);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setSubmitting(true);
        try {
            const payload = {
                ...formData,
                category_id: formData.category_id ? parseInt(formData.category_id) : null,
            };
            if (editingProduct) {
                await api.put(`/api/products/${editingProduct.id}`, payload);
            } else {
                await api.post('/api/products', payload);
            }
            setIsModalOpen(false);
            setEditingProduct(null);
            setFormData({ name: '', category_id: '', type: '', unit: 'Liters' });
            setNotification({ type: 'success', message: editingProduct ? 'Product updated successfully' : 'Product created successfully' });
            fetchProducts();
        } catch (error) {
            console.error(error);
            setNotification({ type: 'error', message: error.response?.data?.message || 'Failed to save product' });
        } finally {
            setSubmitting(false);
        }
    };

    const handleEdit = (product) => {
        setEditingProduct(product);
        setFormData({
            name: product.name,
            category_id: product.category_id || '',
            type: product.type,
            unit: product.unit,
            is_active: product.is_active
        });
        setIsModalOpen(true);
    };

    const handleDeleteClick = (product) => {
        setConfirmation({
            isOpen: true,
            title: 'Archive Product',
            message: `Are you sure you want to archive "${product.name}"? This will hide it from daily inventory but keep historical data.`,
            action: () => handleDelete(product.id),
            isDanger: true
        });
    };

    const handleDelete = async (id) => {
        setSubmitting(true);
        try {
            await api.delete(`/api/products/${id}`);
            setNotification({ type: 'success', message: 'Product archived successfully' });
            fetchProducts();
        } catch (error) {
            console.error(error);
            setNotification({ type: 'error', message: 'Failed to delete product' });
        } finally {
            setSubmitting(false);
        }
    };

    // Filter and paginate products (category-aware)
    const filteredProducts = products.filter(product => {
        if (!searchTerm) return true;
        const search = searchTerm.toLowerCase();
        return (
            product.name?.toLowerCase().includes(search) ||
            product.type?.toLowerCase().includes(search) ||
            product.category?.name?.toLowerCase().includes(search)
        );
    });

    // Group products by category (preserving database sort order)
    const groupedByCategory = filteredProducts.reduce((acc, product) => {
        const categoryName = product.category?.name || 'Uncategorized';
        if (!acc[categoryName]) {
            acc[categoryName] = {
                display_order: product.category?.display_order ?? 999,
                products: []
            };
        }
        acc[categoryName].products.push(product);
        return acc;
    }, {});

    // Sort categories by display_order, then sort products within each category
    const sortedCategoryEntries = Object.entries(groupedByCategory)
        .sort(([, a], [, b]) => (a.display_order ?? 999) - (b.display_order ?? 999))
        .map(([name, data]) => {
            // Sort products within category by display_order
            const sortedProducts = data.products.sort((a, b) =>
                (a.display_order ?? 999) - (b.display_order ?? 999)
            );
            return [name, sortedProducts];
        });

    // Category-aware pagination: keep categories together
    const categoryEntries = sortedCategoryEntries;
    const pages = [];
    let currentPageItems = [];
    let currentPageProductCount = 0;

    categoryEntries.forEach(([categoryName, categoryProducts]) => {
        const categorySize = categoryProducts.length;

        // If adding this category exceeds page size and current page is not empty
        if (currentPageProductCount + categorySize > itemsPerPage && currentPageProductCount > 0) {
            // Start new page
            pages.push(currentPageItems);
            currentPageItems = [];
            currentPageProductCount = 0;
        }

        // Add category to current page
        currentPageItems.push([categoryName, categoryProducts]);
        currentPageProductCount += categorySize;
    });

    // Add last page if not empty
    if (currentPageItems.length > 0) {
        pages.push(currentPageItems);
    }

    const totalPages = pages.length || 1;
    const paginatedCategories = pages[currentPage - 1] || [];
    const startIndex = pages.slice(0, currentPage - 1).reduce((sum, page) =>
        sum + page.reduce((acc, [, prods]) => acc + prods.length, 0), 0
    );
    const endIndex = startIndex + (paginatedCategories.reduce((acc, [, prods]) => acc + prods.length, 0));

    return (
        <div className="space-y-6">
            {submitting && (
                <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-sm">
                    <div className="bg-white rounded-2xl shadow-2xl px-10 py-8 flex flex-col items-center gap-4">
                        <span className="text-5xl animate-bounce">🥛</span>
                        <p className="text-gray-700 font-semibold text-base">Processing…</p>
                    </div>
                </div>
            )}
            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-6 flex justify-between items-center">
                <h2 className="text-3xl font-extrabold text-slate-800 tracking-tight">
                    Product Management
                </h2>
                <button
                    onClick={() => {
                        setEditingProduct(null);
                        setFormData({ name: '', category_id: '', type: '', unit: 'Liters' });
                        setIsModalOpen(true);
                    }}
                    className="flex items-center px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                >
                    <Plus className="w-5 h-5 mr-2" />
                    Add Product
                </button>
            </div>

            {/* Search/Filter Bar */}
            <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4">
                <div className="relative max-w-md">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                        <Search className="h-5 w-5 text-gray-400" />
                    </div>
                    <input
                        type="text"
                        placeholder="Search by name, type, or category..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="block w-full pl-10 pr-3 py-2 border border-gray-300 rounded-lg focus:ring-blue-500 focus:border-blue-500"
                    />
                </div>
            </div>

            {/* Pagination Controls */}
            {filteredProducts.length > 0 && (
                <div className="bg-white rounded-lg shadow-sm border border-gray-200 px-6 py-3 flex items-center justify-between">
                    <div className="text-sm text-gray-700">
                        Showing <span className="font-medium">{startIndex + 1}</span> to <span className="font-medium">{endIndex}</span> of{' '}
                        <span className="font-medium">{filteredProducts.length}</span> results
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                            disabled={currentPage === 1}
                            className="flex items-center gap-1 px-3 py-1.5 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            <ChevronLeft className="w-4 h-4" />
                            Previous
                        </button>
                        <span className="text-sm text-gray-700">
                            Page <span className="font-medium">{currentPage}</span> of <span className="font-medium">{totalPages}</span>
                        </span>
                        <button
                            onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                            disabled={currentPage === totalPages}
                            className="flex items-center gap-1 px-3 py-1.5 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            Next
                            <ChevronRight className="w-4 h-4" />
                        </button>
                    </div>
                </div>
            )}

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
                        {paginatedCategories.map(([category, categoryProducts]) => (
                            <React.Fragment key={category}>
                                <tr className="bg-gray-100 border-l-4 border-blue-500">
                                    <td colSpan={6} className="px-6 py-2 text-sm font-bold text-gray-800 uppercase tracking-wide">
                                        {category}
                                    </td>
                                </tr>
                                {categoryProducts.map((product) => (
                                    <tr key={product.id} className="hover:bg-gray-50">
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
                                            <button onClick={() => handleEdit(product)} className="text-blue-600 hover:text-blue-900 mr-4">
                                                <Edit2 className="w-4 h-4" />
                                            </button>
                                            {product.is_active && (
                                                <button onClick={() => handleDeleteClick(product)} className="text-red-600 hover:text-red-900">
                                                    <Archive className="w-4 h-4" />
                                                </button>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </React.Fragment>
                        ))}
                    </tbody>
                </table>
            </div>

            {isModalOpen && (
                <div className="fixed inset-0 bg-gray-500 bg-opacity-75 flex items-center justify-center z-50">
                    <div className="bg-white rounded-lg p-8 max-w-md w-full">
                        <h3 className="text-lg font-bold mb-4">{editingProduct ? 'Edit Product' : 'Add New Product'}</h3>
                        <form onSubmit={handleSubmit} className="space-y-4">
                            <div>
                                <label className="block text-sm font-medium text-gray-700">Name</label>
                                <input
                                    type="text"
                                    value={formData.name}
                                    onChange={e => setFormData({ ...formData, name: e.target.value })}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2"
                                    required
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-700">Category</label>
                                <select
                                    value={formData.category_id}
                                    onChange={e => setFormData({ ...formData, category_id: e.target.value })}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2"
                                >
                                    <option value="">Select a category</option>
                                    {categories.map(cat => (
                                        <option key={cat.id} value={cat.id}>{cat.name}</option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-700">Type</label>
                                <input
                                    type="text"
                                    value={formData.type}
                                    onChange={e => setFormData({ ...formData, type: e.target.value })}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2"
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-700">Unit</label>
                                <select
                                    value={formData.unit}
                                    onChange={e => setFormData({ ...formData, unit: e.target.value })}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2"
                                >
                                    <option value="Liters">Liters</option>
                                    <option value="Grams">Grams</option>
                                    <option value="Kilograms">Kilograms</option>
                                    <option value="Pieces">Pieces</option>
                                    <option value="Packets">Packets</option>
                                </select>
                            </div>
                            {editingProduct && (
                                <div className="flex items-center">
                                    <input
                                        type="checkbox"
                                        checked={formData.is_active}
                                        onChange={e => setFormData({ ...formData, is_active: e.target.checked })}
                                        className="h-4 w-4 text-blue-600 focus:ring-blue-500 border-gray-300 rounded"
                                    />
                                    <label className="ml-2 block text-sm text-gray-900">Active</label>
                                </div>
                            )}
                            <div className="flex justify-end space-x-3 mt-6">
                                <button
                                    type="button"
                                    onClick={() => setIsModalOpen(false)}
                                    className="px-4 py-2 border border-gray-300 rounded-md text-gray-700 hover:bg-gray-50"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={submitting}
                                    className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50"
                                >
                                    Save
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
            {notification && (
                <Notification
                    type={notification.type}
                    message={notification.message}
                    onClose={() => setNotification(null)}
                />
            )}

            <ConfirmationModal
                isOpen={confirmation.isOpen}
                onClose={() => setConfirmation({ ...confirmation, isOpen: false })}
                onConfirm={confirmation.action}
                title={confirmation.title}
                message={confirmation.message}
                isDanger={confirmation.isDanger}
                confirmText="Archive"
            />
        </div>
    );
};

export default Products;
