import { useState, useEffect } from 'react';
import api from '../api/axios';
import { Plus, Archive, Search } from 'lucide-react';
import Notification from '../components/Notification';
import ConfirmationModal from '../components/ConfirmationModal';
import PageHeader from '../components/PageHeader';
import BusyOverlay from '../components/BusyOverlay';
import { errorMessage } from '../utils/apiError';
import TablePager from '../components/TablePager';
import SearchBox from '../components/SearchBox';
import CategoryTable from '../components/catalog/CategoryTable';
import CategoryFormModal from '../components/catalog/CategoryFormModal';

const Categories = () => {
    const [categories, setCategories] = useState([]);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingCategory, setEditingCategory] = useState(null);
    const [formData, setFormData] = useState({ name: '', description: '' });
    const [notification, setNotification] = useState(null);
    const [confirmation, setConfirmation] = useState({ isOpen: false });
    const [submitting, setSubmitting] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const [currentPage, setCurrentPage] = useState(1);
    const itemsPerPage = 10;

    const fetchCategories = async () => {
        try {
            const res = await api.get('/api/categories?active=true');
            setCategories(res.data);
        } catch (error) {
            console.error(error);
            setNotification({ type: 'error', message: 'Failed to load categories. Please refresh.' });
        }
    };

    useEffect(() => {
        const controller = new AbortController();

        api.get('/api/categories?active=true', { signal: controller.signal })
            .then(res => setCategories(res.data))
            .catch(error => {
                if (error.name !== 'CanceledError' && error.name !== 'AbortError') {
                    setNotification({ type: 'error', message: 'Failed to load categories. Please refresh.' });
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
            if (editingCategory) {
                await api.put(`/api/categories/${editingCategory.id}`, formData);
            } else {
                await api.post('/api/categories', formData);
            }
            setIsModalOpen(false);
            setEditingCategory(null);
            setFormData({ name: '', description: '' });
            fetchCategories();
            setNotification({ type: 'success', message: editingCategory ? 'Category updated successfully' : 'Category created successfully' });
        } catch (error) {
            console.error(error);
            setNotification({ type: 'error', message: errorMessage(error, 'Failed to save category') });
        } finally {
            setSubmitting(false);
        }
    };

    const handleEdit = (category) => {
        setEditingCategory(category);
        setFormData({
            name: category.name,
            description: category.description || '',
            is_active: category.is_active
        });
        setIsModalOpen(true);
    };

    const handleDeleteClick = (category) => {
        setConfirmation({
            isOpen: true,
            title: 'Archive Category',
            message: `Are you sure you want to archive "${category.name}"? All of its products are archived too, and their rates are removed.`,
            action: () => handleDelete(category.id),
            isDanger: true
        });
    };

    const handleDelete = async (id) => {
        setSubmitting(true);
        try {
            await api.delete(`/api/categories/${id}`);
            setNotification({ type: 'success', message: 'Category archived successfully' });
            fetchCategories();
        } catch (error) {
            console.error(error);
            setNotification({ type: 'error', message: errorMessage(error, 'Failed to archive category') });
        } finally {
            setSubmitting(false);
        }
    };

    // Filter and paginate categories
    const filteredCategories = categories.filter(category => {
        if (!searchTerm) return true;
        const search = searchTerm.toLowerCase();
        return category.name?.toLowerCase().includes(search);
    });

    const totalPages = Math.ceil(filteredCategories.length / itemsPerPage);
    const startIndex = (currentPage - 1) * itemsPerPage;
    const endIndex = Math.min(startIndex + itemsPerPage, filteredCategories.length);
    const paginatedCategories = filteredCategories.slice(startIndex, endIndex);

    return (
        <div className="space-y-6">
            {submitting && (
                <BusyOverlay />
            )}
            <PageHeader title="Category Management">
                <button
                    onClick={() => {
                        setEditingCategory(null);
                        setFormData({ name: '', description: '' });
                        setIsModalOpen(true);
                    }}
                    className="flex items-center px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                >
                    <Plus className="w-5 h-5 mr-2" />
                    Add Category
                </button>
            </PageHeader>

            <SearchBox value={searchTerm} onChange={setSearchTerm} placeholder="Search by name..." />

            {filteredCategories.length > 0 && (
                <TablePager from={startIndex} to={endIndex} total={filteredCategories.length} page={currentPage} totalPages={totalPages} onPage={setCurrentPage} />
            )}

            <CategoryTable categories={paginatedCategories} onEdit={handleEdit} onDelete={handleDeleteClick} />

            {isModalOpen && (
                <CategoryFormModal editing={editingCategory} formData={formData} setFormData={setFormData}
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

export default Categories;
