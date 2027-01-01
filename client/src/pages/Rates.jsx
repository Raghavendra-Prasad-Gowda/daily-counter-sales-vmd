import React, { useState, useEffect } from 'react';
import api from '../api/axios';
import { Plus, Edit2, Trash2, Calendar, Search, ChevronLeft, ChevronRight } from 'lucide-react';
import Notification from '../components/Notification';
import ConfirmationModal from '../components/ConfirmationModal';

import { useAuth } from '../context/AuthContext';

import { getIndiaDate } from '../utils/dateUtils';

const Rates = () => {
    const { user } = useAuth();
    const isAdmin = user?.role === 'admin' || user?.isSuperAdmin;
    const [rates, setRates] = useState([]);
    const [products, setProducts] = useState([]);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingRate, setEditingRate] = useState(null);
    const [notification, setNotification] = useState(null);
    const [confirmation, setConfirmation] = useState({ isOpen: false });
    const [submitting, setSubmitting] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const [currentPage, setCurrentPage] = useState(1);
    const itemsPerPage = 10;
    const [formData, setFormData] = useState({
        product_id: '',
        purchase_price: '',
        selling_price: '',
        effective_date: getIndiaDate()
    });

    const fetchRates = async () => {
        try {
            const [ratesRes, productsRes] = await Promise.all([
                api.get('/api/rates'),
                api.get('/api/products?active=true')
            ]);
            setRates(ratesRes.data);
            setProducts(productsRes.data);
        } catch {
            setNotification({ type: 'error', message: 'Failed to load rates. Please refresh.' });
        }
    };

    useEffect(() => {
        fetchRates();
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
                product_id: parseInt(formData.product_id),
                purchase_price: parseFloat(formData.purchase_price),
                selling_price: parseFloat(formData.selling_price),
            };
            if (editingRate) {
                await api.put(`/api/rates/${editingRate.id}`, payload);
            } else {
                await api.post('/api/rates', payload);
            }
            setIsModalOpen(false);
            setEditingRate(null);
            setFormData({
                product_id: '',
                purchase_price: '',
                selling_price: '',
                effective_date: getIndiaDate()
            });
            setNotification({ type: 'success', message: editingRate ? 'Rate updated successfully' : 'Rate added successfully' });
            fetchRates();
        } catch (error) {
            setNotification({ type: 'error', message: error.response?.data?.message || 'Failed to save rate' });
        } finally {
            setSubmitting(false);
        }
    };

    const handleEdit = (rate) => {
        setEditingRate(rate);
        setFormData({
            product_id: rate.product_id,
            purchase_price: rate.purchase_price,
            selling_price: rate.selling_price,
            // A scheduled price keeps its own day unless the admin changes it
            effective_date: rate.is_scheduled ? rate.effective_date.slice(0, 10) : getIndiaDate(),
            is_current: rate.is_current
        });
        setIsModalOpen(true);
    };

    const handleDeleteClick = (rate) => {
        setConfirmation({
            isOpen: true,
            title: 'Delete Rate',
            message: `Are you sure you want to remove the rate for "${rate.product?.name}"?`,
            action: () => handleDelete(rate.id),
            isDanger: true
        });
    };

    const handleDelete = async (id) => {
        setSubmitting(true);
        try {
            await api.delete(`/api/rates/${id}`);
            setNotification({ type: 'success', message: 'Rate deleted successfully' });
            fetchRates();
        } catch {
            setNotification({ type: 'error', message: 'Failed to delete rate' });
        } finally {
            setSubmitting(false);
        }
    };

    // Build a product lookup map once — avoids O(n²) find() inside filter/reduce
    const productMap = products.reduce((map, p) => { map[p.id] = p; return map; }, {});

    // Filter and paginate rates (category-aware)
    const filteredRates = rates.filter(rate => {
        if (!searchTerm) return true;
        const search = searchTerm.toLowerCase();
        const product = productMap[rate.product_id];
        return (
            product?.name?.toLowerCase().includes(search) ||
            product?.type?.toLowerCase().includes(search)
        );
    });

    // Group rates by category (preserving database sort order)
    const groupedByCategory = filteredRates.reduce((acc, rate) => {
        const product = productMap[rate.product_id];
        const categoryName = product?.category?.name || 'Uncategorized';
        if (!acc[categoryName]) {
            acc[categoryName] = {
                display_order: product?.category?.display_order ?? 999,
                rates: []
            };
        }
        acc[categoryName].rates.push({ ...rate, product });
        return acc;
    }, {});

    // Sort categories by display_order, then sort rates within each category by product display_order
    const sortedCategoryEntries = Object.entries(groupedByCategory)
        .sort(([, a], [, b]) => (a.display_order ?? 999) - (b.display_order ?? 999))
        .map(([name, data]) => {
            // Sort rates within category by product display_order
            const sortedRates = data.rates.sort((a, b) =>
                (a.product?.display_order ?? 999) - (b.product?.display_order ?? 999)
            );
            return [name, sortedRates];
        });

    // Category-aware pagination: keep categories together
    const categoryEntries = sortedCategoryEntries;
    const pages = [];
    let currentPageItems = [];
    let currentPageRateCount = 0;

    categoryEntries.forEach(([categoryName, categoryRates]) => {
        const categorySize = categoryRates.length;

        // If adding this category exceeds page size and current page is not empty
        if (currentPageRateCount + categorySize > itemsPerPage && currentPageRateCount > 0) {
            // Start new page
            pages.push(currentPageItems);
            currentPageItems = [];
            currentPageRateCount = 0;
        }

        // Add category to current page
        currentPageItems.push([categoryName, categoryRates]);
        currentPageRateCount += categorySize;
    });

    // Add last page if not empty
    if (currentPageItems.length > 0) {
        pages.push(currentPageItems);
    }

    const totalPages = pages.length || 1;
    const paginatedCategories = pages[currentPage - 1] || [];
    const startIndex = pages.slice(0, currentPage - 1).reduce((sum, page) =>
        sum + page.reduce((acc, [, rts]) => acc + rts.length, 0), 0
    );
    const endIndex = startIndex + (paginatedCategories.reduce((acc, [, rts]) => acc + rts.length, 0));

    return (
        <div className="space-y-6">
            {submitting && (
                <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-sm">
                    <div className="bg-white rounded-2xl shadow-2xl px-10 py-8 flex flex-col items-center gap-4">
                        <span className="text-5xl animate-bounce">🥛</span>
                        <p className="text-blue-700 font-semibold text-base">Processing…</p>
                    </div>
                </div>
            )}
            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-6 flex justify-between items-center">
                <h2 className="text-3xl font-extrabold text-gray-900 tracking-tight">
                    Rate Sheet
                </h2>
                {isAdmin && (
                    <button
                        onClick={() => {
                            setEditingRate(null);
                            setFormData({
                                product_id: products[0]?.id || '',
                                purchase_price: '',
                                selling_price: '',
                                effective_date: getIndiaDate()
                            });
                            setIsModalOpen(true);
                        }}
                        className="flex items-center px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                    >
                        <Plus className="w-5 h-5 mr-2" />
                        Update Rates
                    </button>
                )}
            </div>

            {/* Search/Filter Bar */}
            <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4">
                <div className="relative max-w-md">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                        <Search className="h-5 w-5 text-gray-400" />
                    </div>
                    <input
                        type="text"
                        placeholder="Search by product name..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="block w-full pl-10 pr-3 py-2 border border-gray-300 rounded-lg focus:ring-blue-500 focus:border-blue-500"
                    />
                </div>
            </div>

            {/* Pagination Controls */}
            {filteredRates.length > 0 && (
                <div className="bg-white rounded-lg shadow-sm border border-gray-200 px-6 py-3 flex items-center justify-between">
                    <div className="text-sm text-gray-700">
                        Showing <span className="font-medium">{startIndex + 1}</span> to <span className="font-medium">{endIndex}</span> of{' '}
                        <span className="font-medium">{filteredRates.length}</span> results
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
                            <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Product</th>
                            {isAdmin && <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Purchase Price</th>}
                            <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Selling Price</th>
                            {isAdmin && <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Profit</th>}
                            <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Effective Date</th>
                            {isAdmin && <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Actions</th>}
                        </tr>
                    </thead>
                    <tbody className="bg-white divide-y divide-gray-200">
                        {paginatedCategories.map(([category, categoryRates]) => (
                            <React.Fragment key={category}>
                                <tr className="bg-gray-100 border-l-4 border-blue-500">
                                    <td colSpan={isAdmin ? 6 : 3} className="px-6 py-2 text-sm font-bold text-gray-800 uppercase tracking-wide">
                                        {category}
                                    </td>
                                </tr>
                                {categoryRates.map((rate) => {
                                    // Safety check: skip if product is missing
                                    if (!rate.product) {
                                        return null;
                                    }
                                    return (
                                        <tr key={rate.id} className="hover:bg-gray-50">
                                            <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900 text-center">{rate.product.name || 'Unknown Product'}</td>
                                            {isAdmin && <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 text-center">₹{rate.purchase_price}</td>}
                                            <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 text-center">₹{rate.selling_price}</td>
                                            {isAdmin && <td className="px-6 py-4 whitespace-nowrap text-sm text-green-600 font-medium text-center">₹{rate.profit?.toFixed(2) || '0.00'}</td>}
                                            <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 text-center">
                                                {new Date(rate.effective_date).toLocaleDateString()}
                                                {rate.is_scheduled && <span className="ml-2 px-2 py-0.5 text-xs font-semibold rounded-full bg-amber-100 text-amber-800">Scheduled</span>}
                                            </td>
                                            {isAdmin && (
                                                <td className="px-6 py-4 whitespace-nowrap text-center text-sm font-medium">
                                                    <button onClick={() => handleEdit(rate)} aria-label={`Edit rate for ${rate.product.name}`} className="text-blue-600 hover:text-blue-900">
                                                        <Edit2 className="w-4 h-4" />
                                                    </button>
                                                    <button onClick={() => handleDeleteClick(rate)} aria-label={`Delete rate for ${rate.product.name}`} className="text-red-600 hover:text-red-900 ml-4">
                                                        <Trash2 className="w-4 h-4" />
                                                    </button>
                                                </td>
                                            )}
                                        </tr>
                                    );
                                })}
                            </React.Fragment>
                        ))}
                    </tbody>
                </table>
            </div>

            {isModalOpen && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50">
                    <div className="bg-white rounded-lg p-8 max-w-md w-full">
                        <h3 className="text-lg font-bold mb-4">{editingRate ? 'Edit Rate' : 'Add New Rate'}</h3>
                        <form onSubmit={handleSubmit} className="space-y-4">
                            <div>
                                <label className="block text-sm font-medium text-gray-700">Product</label>
                                <select
                                    value={formData.product_id}
                                    onChange={e => setFormData({ ...formData, product_id: e.target.value })}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2"
                                    disabled={!!editingRate}
                                    required
                                >
                                    <option value="">Select Product</option>
                                    {products.map(p => (
                                        <option key={p.id} value={p.id}>{p.name}</option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-700">Purchase Price</label>
                                <input
                                    type="number"
                                    step="0.01"
                                    value={formData.purchase_price}
                                    onChange={e => setFormData({ ...formData, purchase_price: e.target.value })}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2"
                                    required
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-700">Selling Price</label>
                                <input
                                    type="number"
                                    step="0.01"
                                    value={formData.selling_price}
                                    onChange={e => setFormData({ ...formData, selling_price: e.target.value })}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2"
                                    required
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-700">Effective Date</label>
                                <input
                                    type="date"
                                    value={formData.effective_date}
                                    onChange={e => setFormData({ ...formData, effective_date: e.target.value })}
                                    min={user?.isSuperAdmin ? undefined : getIndiaDate()}
                                    max={editingRate?.is_scheduled ? undefined : getIndiaDate()}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2"
                                    required
                                />
                                {!user?.isSuperAdmin && (
                                    <p className="mt-1 text-xs text-gray-500">Only super admins can set past dates</p>
                                )}
                            </div>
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
                confirmText="Delete"
            />
        </div>
    );
};

export default Rates;
