import { useState, useEffect } from 'react';
import api from '../api/axios';
import { Plus, Archive, Search } from 'lucide-react';
import Notification from '../components/Notification';
import ConfirmationModal from '../components/ConfirmationModal';
import PageHeader from '../components/PageHeader';
import BusyOverlay from '../components/BusyOverlay';
import { errorMessage } from '../utils/apiError';
import TablePager from '../components/TablePager';
import { paginateGroups } from '../utils/paginateGroups';
import SearchBox from '../components/SearchBox';
import ProductTable from '../components/catalog/ProductTable';
import ProductFormModal from '../components/catalog/ProductFormModal';

const Products = () => {
    const [products, setProducts] = useState([]);
    const [categories, setCategories] = useState([]);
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
        } catch {
            setNotification({ type: 'error', message: 'Failed to load products. Please refresh.' });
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
                if (error.name !== 'CanceledError' && error.name !== 'AbortError') {
                            setNotification({ type: 'error', message: 'Failed to load data. Please refresh.' });
                }
            });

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
            setNotification({ type: 'error', message: errorMessage(error, 'Failed to save product') });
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
            setNotification({ type: 'error', message: errorMessage(error, 'Failed to delete product') });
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

    const { shown: paginatedCategories, totalPages, from: startIndex, to: endIndex } =
        paginateGroups(sortedCategoryEntries, currentPage, itemsPerPage);

    return (
        <div className="space-y-6">
            {submitting && (
                <BusyOverlay />
            )}
            <PageHeader title="Product Management">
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
            </PageHeader>

            <SearchBox value={searchTerm} onChange={setSearchTerm} placeholder="Search by name, type, or category..." />

            {filteredProducts.length > 0 && (
                <TablePager from={startIndex} to={endIndex} total={filteredProducts.length} page={currentPage} totalPages={totalPages} onPage={setCurrentPage} />
            )}

            <ProductTable groups={paginatedCategories} onEdit={handleEdit} onDelete={handleDeleteClick} />

            {isModalOpen && (
                <ProductFormModal editing={editingProduct} formData={formData} setFormData={setFormData} categories={categories}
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
                confirmText="Archive"
            />
        </div>
    );
};

export default Products;
