import { useState, useEffect } from 'react';
import api from '../api/axios';
import { keepSession } from '../utils/session';
import { Plus, Search } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import Notification from '../components/Notification';
import ConfirmationModal from '../components/ConfirmationModal';
import PageHeader from '../components/PageHeader';
import BusyOverlay from '../components/BusyOverlay';
import TablePager from '../components/TablePager';
import UserTable from '../components/users/UserTable';
import UserFormModal from '../components/users/UserFormModal';
import ResetPasswordModal from '../components/users/ResetPasswordModal';
import { errorMessage } from '../utils/apiError';

const Users = () => {
    const { user: currentUser } = useAuth();
    const [users, setUsers] = useState([]);
    const [shifts, setShifts] = useState([]);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingUser, setEditingUser] = useState(null);
    const [notification, setNotification] = useState(null);
    const [confirmation, setConfirmation] = useState({ isOpen: false });
    const [submitting, setSubmitting] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const [currentPage, setCurrentPage] = useState(1);
    const itemsPerPage = 10;

    const [formData, setFormData] = useState({
        username: '',
        mobile: '',
        password: '',
        role: 'salesperson',
        shift_id: '',
        is_active: true
    });

    const [resetUserId, setResetUserId] = useState(null);

    // Super admin forcing/lifting the MFA requirement on another admin.
    const handleToggleMfaRequired = (user) => {
        const requiring = !user.mfa_required;
        setConfirmation({
            isOpen: true,
            title: requiring ? 'Require MFA' : 'Stop Requiring MFA',
            message: requiring
                ? `${user.username} will be asked to set up an authenticator app the next time they sign in.`
                : `${user.username} will no longer need MFA, and their current MFA enrollment will be removed.`,
            confirmText: requiring ? 'Require MFA' : 'Stop Requiring',
            action: async () => {
                try {
                    await api.put(`/api/users/${user.id}/mfa-required`, { required: requiring });
                    setNotification({ type: 'success', message: `MFA ${requiring ? 'required' : 'no longer required'} for ${user.username}` });
                    await fetchUsers();
                } catch (error) {
                    setNotification({ type: 'error', message: errorMessage(error, 'Failed to update MFA requirement') });
                }
                setConfirmation({ isOpen: false });
            }
        });
    };

    const fetchUsers = async () => {
        try {
            const res = await api.get('/api/users');
            setUsers(res.data);
        } catch (error) {
            setNotification({ type: 'error', message: errorMessage(error, 'Failed to fetch users') });
        }
    };

    useEffect(() => {
        const controller = new AbortController();

        Promise.all([
            api.get('/api/users', { signal: controller.signal }),
            api.get('/api/shifts', { signal: controller.signal })
        ])
            .then(([usersRes, shiftsRes]) => {
                setUsers(usersRes.data);
                setShifts(shiftsRes.data);
            })
            .catch(error => {
                if (error.name !== 'CanceledError' && error.name !== 'AbortError') {
                            setNotification({ type: 'error', message: errorMessage(error, 'Failed to fetch data') });
                }
            });

        return () => controller.abort();
    }, []);

    // Reset to page 1 when search changes
    useEffect(() => {
        setCurrentPage(1);
    }, [searchTerm]);

    const handleOpenCreateModal = () => {
        setEditingUser(null);
        setFormData({ username: '', mobile: '', password: '', role: 'salesperson', shift_id: '', is_active: true });
        setIsModalOpen(true);
    };

    const handleOpenEditModal = (user) => {
        setEditingUser(user);
        setFormData({
            username: user.username,
            mobile: user.mobile || '',
            password: '',
            role: user.is_super_admin ? 'super_admin' : user.role,
            shift_id: user.shift_id ?? '',
            is_active: user.is_active
        });
        setIsModalOpen(true);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setSubmitting(true);
        try {
            const shiftIdValue = formData.shift_id ? parseInt(formData.shift_id) : null;
            if (editingUser) {
                await api.put(`/api/users/${editingUser.id}`, {
                    username: formData.username,
                    mobile: formData.mobile,
                    role: formData.role,
                    shift_id: shiftIdValue,
                    is_active: formData.is_active
                });
            } else {
                await api.post('/api/auth/register', {
                    username: formData.username,
                    mobile: formData.mobile,
                    password: formData.password,
                    role: formData.role,
                    shift_id: shiftIdValue
                });
            }
            setIsModalOpen(false);
            setEditingUser(null);
            setFormData({ username: '', mobile: '', password: '', role: 'salesperson', shift_id: '', is_active: true });
            setNotification({ type: 'success', message: editingUser ? 'User updated successfully' : 'User created successfully' });
            fetchUsers();
        } catch (error) {
            setNotification({ type: 'error', message: errorMessage(error, 'Operation failed') });
        } finally {
            setSubmitting(false);
        }
    };

    const handleResetPassword = async (password) => {
        setSubmitting(true);
        try {
            const res = await api.post(`/api/users/${resetUserId}/reset-password`, { password });
            keepSession(res.data?.accessToken); // sent only when you reset your own
            setResetUserId(null);
            setNotification({ type: 'success', message: 'Password reset successfully' });
        } catch (error) {
            setNotification({ type: 'error', message: errorMessage(error, 'Failed to reset password') });
        } finally {
            setSubmitting(false);
        }
    };

    const handleDeleteClick = (user) => {
        setConfirmation({
            isOpen: true,
            title: 'Delete User',
            message: `Are you sure you want to delete user "${user.username}"?`,
            action: () => handleDelete(user.id),
            isDanger: true
        });
    };

    const handleDelete = async (id) => {
        setSubmitting(true);
        try {
            await api.delete(`/api/users/${id}`);
            setNotification({ type: 'success', message: 'User deleted successfully' });
            fetchUsers();
        } catch (error) {
            setNotification({ type: 'error', message: errorMessage(error, 'Failed to delete user') });
        } finally {
            setConfirmation({ ...confirmation, isOpen: false });
            setSubmitting(false);
        }
    };

    // Filter and paginate users
    const filteredUsers = users.filter(user => {
        if (!searchTerm) return true;
        const search = searchTerm.toLowerCase();
        return (
            user.username?.toLowerCase().includes(search) ||
            user.mobile?.toLowerCase().includes(search)
        );
    });

    const totalPages = Math.ceil(filteredUsers.length / itemsPerPage);
    const startIndex = (currentPage - 1) * itemsPerPage;
    const endIndex = Math.min(startIndex + itemsPerPage, filteredUsers.length);
    const paginatedUsers = filteredUsers.slice(startIndex, endIndex);

    return (
        <div className="space-y-6">
            {submitting && (
                <BusyOverlay />
            )}
            <PageHeader title="User Management">
                <button
                    onClick={handleOpenCreateModal}
                    className="flex items-center px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                >
                    <Plus className="w-5 h-5 mr-2" />
                    Add User
                </button>
            </PageHeader>

            {/* Search Bar */}
            <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4">
                <div className="relative max-w-md">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                        <Search className="h-5 w-5 text-gray-400" />
                    </div>
                    <input
                        type="text"
                        placeholder="Search by username or mobile..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="block w-full pl-10 pr-3 py-2 border border-gray-300 rounded-lg focus:ring-blue-500 focus:border-blue-500"
                    />
                </div>
            </div>

            {filteredUsers.length > 0 && (
                <TablePager from={startIndex} to={endIndex} total={filteredUsers.length} page={currentPage} totalPages={totalPages} onPage={setCurrentPage} />
            )}

            <UserTable users={paginatedUsers} currentUser={currentUser} onEdit={handleOpenEditModal}
                onResetPassword={(user) => setResetUserId(user.id)} onToggleMfa={handleToggleMfaRequired} onDelete={handleDeleteClick} />

            {isModalOpen && (
                <UserFormModal editingUser={editingUser} formData={formData} setFormData={setFormData} shifts={shifts}
                    currentUser={currentUser} submitting={submitting} onSubmit={handleSubmit} onClose={() => setIsModalOpen(false)} />
            )}

            {resetUserId !== null && (
                <ResetPasswordModal submitting={submitting} onSubmit={handleResetPassword} onClose={() => setResetUserId(null)} />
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
                confirmText={confirmation.confirmText || 'Delete'}
            />
        </div>
    );
};

export default Users;
