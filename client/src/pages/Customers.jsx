import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/axios';
import { Plus, Search, Trash2, RotateCcw, BookOpen, CalendarDays } from 'lucide-react';
import Notification from '../components/Notification';
import ConfirmationModal from '../components/ConfirmationModal';
import ProductPicker from '../components/ProductPicker';
import Pagination from '../components/Pagination';
import { formatRupees } from '../utils/constants';

const PAGE_SIZE = 25;
const SEARCH_DEBOUNCE_MS = 300;
const EMPTY_FORM = { name: '', mobile: '', opening_balance: '', product_ids: [] };

const Customers = () => {
    const [customers, setCustomers] = useState([]);
    const [products, setProducts] = useState([]);
    const [totalOutstanding, setTotalOutstanding] = useState(0);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');
    const [page, setPage] = useState(1);
    const [pagination, setPagination] = useState(null);
    const [showInactive, setShowInactive] = useState(false);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [formData, setFormData] = useState(EMPTY_FORM);
    const [notification, setNotification] = useState(null);
    const [confirmation, setConfirmation] = useState({ isOpen: false });
    const [submitting, setSubmitting] = useState(false);

    const fetchCustomers = useCallback(async () => {
        try {
            const params = { include_inactive: showInactive, page, limit: PAGE_SIZE };
            if (debouncedSearch) params.search = debouncedSearch;
            const res = await api.get('/api/customers', { params });
            setCustomers(res.data.customers);
            setTotalOutstanding(res.data.total_outstanding);
            setPagination(res.data.pagination || null);
            // The server clamps a page past the end (e.g. after deleting the last row on it).
            if (res.data.pagination && res.data.pagination.page !== page) setPage(res.data.pagination.page);
        } catch (err) {
            setNotification({ type: 'error', message: err.response?.data?.message || 'Failed to load customers. Please refresh.' });
        } finally {
            setLoading(false);
        }
    }, [showInactive, page, debouncedSearch]);

    useEffect(() => {
        fetchCustomers();
    }, [fetchCustomers]);

    // Search runs on the server so it covers every customer, not just the current page.
    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(searchTerm.trim());
            setPage(1);
        }, SEARCH_DEBOUNCE_MS);
        return () => clearTimeout(timer);
    }, [searchTerm]);

    // Products enabled in the daily sales counter (active only)
    useEffect(() => {
        api.get('/api/products')
            .then(res => setProducts(Array.isArray(res.data) ? res.data : []))
            .catch(() => setProducts([]));
    }, []);

    const handleCreate = async (e) => {
        e.preventDefault();
        setSubmitting(true);
        try {
            const payload = { name: formData.name, mobile: formData.mobile || undefined };
            if (formData.opening_balance !== '') {
                payload.opening_balance = Number(formData.opening_balance);
                if (formData.product_ids.length > 0) payload.product_ids = formData.product_ids;
            }
            await api.post('/api/customers', payload);
            setIsModalOpen(false);
            setFormData(EMPTY_FORM);
            setNotification({ type: 'success', message: 'Customer created successfully' });
            fetchCustomers();
        } catch (err) {
            setNotification({ type: 'error', message: err.response?.data?.message || 'Failed to create customer' });
        } finally {
            setSubmitting(false);
        }
    };

    const runAction = async (request, successMessage, failMessage) => {
        setSubmitting(true);
        try {
            await request();
            setNotification({ type: 'success', message: successMessage });
            fetchCustomers();
        } catch (err) {
            setNotification({ type: 'error', message: err.response?.data?.message || failMessage });
        } finally {
            setSubmitting(false);
        }
    };

    const handleDeleteClick = (customer) => {
        setConfirmation({
            isOpen: true,
            title: 'Delete Customer',
            message: `Delete "${customer.name}"? Their history is kept and you can restore them later. Customers with an unpaid balance cannot be deleted.`,
            action: () => runAction(() => api.delete(`/api/customers/${customer.id}`), 'Customer deleted', 'Failed to delete customer'),
            isDanger: true
        });
    };

    const handleRestore = (customer) =>
        runAction(() => api.patch(`/api/customers/${customer.id}/restore`), 'Customer restored', 'Failed to restore customer');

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

            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-4 md:p-6 flex flex-col sm:flex-row gap-4 sm:justify-between sm:items-center">
                <div>
                    <h2 className="text-2xl md:text-3xl font-extrabold text-gray-900 tracking-tight">Customer Credit</h2>
                    <p className="text-sm text-gray-500 mt-1">Track money customers owe you</p>
                </div>
                <div className="flex flex-col sm:flex-row gap-3">
                    <Link
                        to="/customers/daily-summary"
                        className="flex items-center justify-center px-4 py-2 bg-white text-blue-700 border border-blue-200 rounded-lg hover:bg-blue-50 transition-colors"
                    >
                        <CalendarDays className="w-5 h-5 mr-2" />
                        Daily Summary
                    </Link>
                    <button
                        onClick={() => { setFormData(EMPTY_FORM); setIsModalOpen(true); }}
                        className="flex items-center justify-center px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                    >
                        <Plus className="w-5 h-5 mr-2" />
                        Add Customer
                    </button>
                </div>
            </div>

            <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 md:p-6">
                <p className="text-sm font-medium text-gray-500">Total outstanding (active customers)</p>
                <p className="text-3xl font-extrabold text-red-600 mt-1">{formatRupees(totalOutstanding)}</p>
            </div>

            <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4 flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
                <div className="relative w-full max-w-md">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                        <Search className="h-5 w-5 text-gray-400" />
                    </div>
                    <input
                        type="text"
                        placeholder="Search by name or mobile..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="block w-full pl-10 pr-3 py-2 border border-gray-300 rounded-lg focus:ring-blue-500 focus:border-blue-500"
                    />
                </div>
                <label className="flex items-center text-sm text-gray-700 select-none">
                    <input
                        type="checkbox"
                        checked={showInactive}
                        onChange={(e) => { setShowInactive(e.target.checked); setPage(1); }}
                        className="h-4 w-4 mr-2 text-blue-600 border-gray-300 rounded"
                    />
                    Show deleted customers
                </label>
            </div>

            <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200">
                    <thead className="bg-blue-50 border-b border-blue-100">
                        <tr>
                            <th className="px-4 md:px-6 py-3 text-left text-sm font-bold text-blue-800 uppercase tracking-wide">Name</th>
                            <th className="px-4 md:px-6 py-3 text-left text-sm font-bold text-blue-800 uppercase tracking-wide">Mobile</th>
                            <th className="px-4 md:px-6 py-3 text-left text-sm font-bold text-blue-800 uppercase tracking-wide">Created By</th>
                            <th className="px-4 md:px-6 py-3 text-right text-sm font-bold text-blue-800 uppercase tracking-wide">Balance Owed</th>
                            <th className="px-4 md:px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Actions</th>
                        </tr>
                    </thead>
                    <tbody className="bg-white divide-y divide-gray-200">
                        {loading && (
                            <tr><td colSpan="5" className="px-6 py-8 text-center text-gray-500">Loading…</td></tr>
                        )}
                        {!loading && customers.length === 0 && (
                            <tr><td colSpan="5" className="px-6 py-8 text-center text-gray-500">No customers found</td></tr>
                        )}
                        {customers.map((c) => (
                            <tr key={c.id} className={c.is_active ? 'hover:bg-gray-50' : 'bg-gray-50 text-gray-400'}>
                                <td className="px-4 md:px-6 py-4 text-sm font-medium">
                                    {c.name}
                                    {!c.is_active && <span className="ml-2 px-2 text-xs font-semibold rounded-full bg-red-100 text-red-800">Deleted</span>}
                                </td>
                                <td className="px-4 md:px-6 py-4 text-sm">{c.mobile || '—'}</td>
                                <td className="px-4 md:px-6 py-4 text-sm whitespace-nowrap">
                                    {c.created_by_name ? (
                                        <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-purple-100 text-purple-800">{c.created_by_name}</span>
                                    ) : '—'}
                                </td>
                                <td className={`px-4 md:px-6 py-4 text-sm text-right font-semibold ${c.balance > 0 ? 'text-red-600' : 'text-green-600'}`}>
                                    {formatRupees(c.balance)}
                                </td>
                                <td className="px-4 md:px-6 py-4 whitespace-nowrap text-center text-sm font-medium">
                                    <Link to={`/customers/${c.id}`} className="inline-flex items-center text-blue-600 hover:text-blue-900 mr-4" title="Open ledger">
                                        <BookOpen className="w-4 h-4 mr-1" /> Ledger
                                    </Link>
                                    {c.is_active ? (
                                        <button onClick={() => handleDeleteClick(c)} className="text-red-600 hover:text-red-900" title="Delete customer" aria-label={`Delete ${c.name}`}>
                                            <Trash2 className="w-4 h-4" />
                                        </button>
                                    ) : (
                                        <button onClick={() => handleRestore(c)} className="text-green-600 hover:text-green-800" title="Restore customer" aria-label={`Restore ${c.name}`}>
                                            <RotateCcw className="w-4 h-4" />
                                        </button>
                                    )}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            <Pagination pagination={pagination} onPageChange={setPage} noun="customers" />

            {isModalOpen && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
                    <div className="bg-white rounded-lg p-6 md:p-8 max-w-md w-full">
                        <h3 className="text-lg font-bold mb-4">Add New Customer</h3>
                        <form onSubmit={handleCreate} className="space-y-4">
                            <div>
                                <label className="block text-sm font-medium text-gray-700">Name</label>
                                <input
                                    type="text"
                                    value={formData.name}
                                    onChange={e => setFormData({ ...formData, name: e.target.value })}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2"
                                    maxLength={255}
                                    required
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-700">Mobile (optional)</label>
                                <input
                                    type="tel"
                                    value={formData.mobile}
                                    onChange={e => setFormData({ ...formData, mobile: e.target.value })}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2"
                                    maxLength={20}
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-700">Opening balance owed (₹, optional)</label>
                                <input
                                    type="number"
                                    min="0.01"
                                    step="0.01"
                                    value={formData.opening_balance}
                                    onChange={e => setFormData({ ...formData, opening_balance: e.target.value })}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2"
                                />
                            </div>
                            {formData.opening_balance !== '' && (
                                <ProductPicker products={products} value={formData.product_ids} label="Products for this balance (optional)"
                                    onChange={ids => setFormData({ ...formData, product_ids: ids })} />
                            )}
                            <div className="flex justify-end space-x-3 mt-6">
                                <button type="button" onClick={() => setIsModalOpen(false)} className="px-4 py-2 border border-gray-300 rounded-md text-gray-700 hover:bg-gray-50">
                                    Cancel
                                </button>
                                <button type="submit" disabled={submitting} className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50">
                                    Save
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {notification && (
                <Notification type={notification.type} message={notification.message} onClose={() => setNotification(null)} />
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

export default Customers;
