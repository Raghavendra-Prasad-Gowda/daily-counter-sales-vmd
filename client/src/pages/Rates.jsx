import { useState, useEffect } from 'react';
import api from '../api/axios';
import { Plus, Search } from 'lucide-react';
import Notification from '../components/Notification';
import ConfirmationModal from '../components/ConfirmationModal';
import { useAuth } from '../context/AuthContext';
import { getIndiaDate } from '../utils/dateUtils';
import PageHeader from '../components/PageHeader';
import BusyOverlay from '../components/BusyOverlay';
import { errorMessage } from '../utils/apiError';
import TablePager from '../components/TablePager';
import { paginateGroups } from '../utils/paginateGroups';
import SearchBox from '../components/SearchBox';
import RateTable from '../components/catalog/RateTable';
import RateFormModal from '../components/catalog/RateFormModal';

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
            setNotification({ type: 'error', message: errorMessage(error, 'Failed to save rate') });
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

    const { shown: paginatedCategories, totalPages, from: startIndex, to: endIndex } =
        paginateGroups(sortedCategoryEntries, currentPage, itemsPerPage);

    return (
        <div className="space-y-6">
            {submitting && (
                <BusyOverlay />
            )}
            <PageHeader title="Rate Sheet">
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
            </PageHeader>

            <SearchBox value={searchTerm} onChange={setSearchTerm} placeholder="Search by product name..." />

            {filteredRates.length > 0 && (
                <TablePager from={startIndex} to={endIndex} total={filteredRates.length} page={currentPage} totalPages={totalPages} onPage={setCurrentPage} />
            )}

            <RateTable groups={paginatedCategories} isAdmin={isAdmin} onEdit={handleEdit} onDelete={handleDeleteClick} />

            {isModalOpen && (
                <RateFormModal editing={editingRate} formData={formData} setFormData={setFormData} products={products} isSuperAdmin={user?.isSuperAdmin}
                    submitting={submitting} onSubmit={handleSubmit} onClose={() => setIsModalOpen(false)} />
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
