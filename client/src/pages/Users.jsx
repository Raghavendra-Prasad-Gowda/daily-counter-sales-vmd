import { useState, useEffect } from 'react';
import api from '../api/axios';
import { UserPlus, Trash2, Plus, Pencil, Key, X, Shield, ShieldCheck, Search, ChevronLeft, ChevronRight } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import Notification from '../components/Notification';
import ConfirmationModal from '../components/ConfirmationModal';
import { MIN_PASSWORD_LENGTH } from '../utils/constants';

const Users = () => {
    const { user: currentUser } = useAuth();
    const [users, setUsers] = useState([]);
    const [shifts, setShifts] = useState([]);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [isResetModalOpen, setIsResetModalOpen] = useState(false);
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

    const [resetPasswordData, setResetPasswordData] = useState({
        userId: null,
        password: ''
    });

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
                    setNotification({ type: 'error', message: error.response?.data?.message || 'Failed to update MFA requirement' });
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
            setNotification({ type: 'error', message: error.response?.data?.message || 'Failed to fetch users' });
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
                            setNotification({ type: 'error', message: error.response?.data?.message || 'Failed to fetch data' });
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

    const handleOpenResetModal = (user) => {
        setResetPasswordData({ userId: user.id, password: '' });
        setIsResetModalOpen(true);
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
            setNotification({ type: 'error', message: error.response?.data?.message || 'Operation failed' });
        } finally {
            setSubmitting(false);
        }
    };

    const handleResetPasswordSubmit = async (e) => {
        e.preventDefault();
        setSubmitting(true);
        try {
            await api.post(`/api/users/${resetPasswordData.userId}/reset-password`, {
                password: resetPasswordData.password
            });
            setIsResetModalOpen(false);
            setResetPasswordData({ userId: null, password: '' });
            setNotification({ type: 'success', message: 'Password reset successfully' });
        } catch (error) {
            setNotification({ type: 'error', message: error.response?.data?.message || 'Failed to reset password' });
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
            const errorMessage = error.response?.data?.message || 'Failed to delete user';
            setNotification({ type: 'error', message: errorMessage });
        } finally {
            setConfirmation({ ...confirmation, isOpen: false });
            setSubmitting(false);
        }
    };

    // The server refuses to deactivate a super admin until they are changed to Admin
    const mustStayActive = Boolean(editingUser?.is_active) && formData.role === 'super_admin';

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
                <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-sm">
                    <div className="bg-white rounded-2xl shadow-2xl px-10 py-8 flex flex-col items-center gap-4">
                        <span className="text-5xl animate-bounce">🥛</span>
                        <p className="text-blue-700 font-semibold text-base">Processing…</p>
                    </div>
                </div>
            )}
            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-6 flex justify-between items-center">
                <h2 className="text-3xl font-extrabold text-gray-900 tracking-tight">
                    User Management
                </h2>
                <button
                    onClick={handleOpenCreateModal}
                    className="flex items-center px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                >
                    <Plus className="w-5 h-5 mr-2" />
                    Add User
                </button>
            </div>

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

            {/* Pagination Controls */}
            {filteredUsers.length > 0 && (
                <div className="bg-white rounded-lg shadow-sm border border-gray-200 px-6 py-3 flex items-center justify-between">
                    <div className="text-sm text-gray-700">
                        Showing <span className="font-medium">{startIndex + 1}</span> to <span className="font-medium">{endIndex}</span> of{' '}
                        <span className="font-medium">{filteredUsers.length}</span> results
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

            <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200">
                    <thead className="bg-blue-50 border-b border-blue-100">
                        <tr>
                            <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Username</th>
                            <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Mobile</th>
                            <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Role</th>
                            <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Shift</th>
                            <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Status</th>
                            <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">MFA</th>
                            <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Created At</th>
                            <th className="px-6 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide">Actions</th>
                        </tr>
                    </thead>
                    <tbody className="bg-white divide-y divide-gray-200">
                        {paginatedUsers.map((user) => (
                            <tr key={user.id} className="hover:bg-gray-50">
                                <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900 text-center">{user.username}</td>
                                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 text-center">{user.mobile}</td>
                                <td className="px-6 py-4 whitespace-nowrap text-center">
                                    <div className="flex items-center justify-center gap-2">
                                        <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${user.role === 'admin'
                                            ? 'bg-purple-100 text-purple-800'
                                            : user.role === 'salesperson'
                                                ? 'bg-blue-100 text-blue-800'
                                                : 'bg-green-100 text-green-800'
                                            }`}>
                                            {user.is_super_admin ? 'Super Admin' : user.role === 'salesperson' ? 'Salesperson' : 'Admin'}
                                        </span>
                                        {user.is_super_admin && (
                                            <Shield className="w-4 h-4 text-yellow-500" title="Super Admin" />
                                        )}
                                    </div>
                                </td>
                                <td className="px-6 py-4 whitespace-nowrap text-center">
                                    {user.shift ? (
                                        <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-blue-100 text-blue-800">
                                            {user.shift.name} ({user.shift.login_time})
                                        </span>
                                    ) : (
                                        <span className="text-xs text-gray-400">—</span>
                                    )}
                                </td>
                                <td className="px-6 py-4 whitespace-nowrap text-center">
                                    <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${user.is_active ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
                                        }`}>
                                        {user.is_active ? 'Active' : 'Inactive'}
                                    </span>
                                </td>
                                <td className="px-6 py-4 whitespace-nowrap text-center">
                                    {user.role === 'admin' ? (
                                        <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${user.mfa_enabled
                                            ? 'bg-green-100 text-green-800'
                                            : user.mfa_required ? 'bg-amber-100 text-amber-800' : 'bg-gray-100 text-gray-600'
                                            }`}>
                                            {user.mfa_enabled ? 'On' : user.mfa_required ? 'Required' : 'Off'}
                                        </span>
                                    ) : (
                                        <span className="text-xs text-gray-400">—</span>
                                    )}
                                </td>
                                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 text-center">
                                    {new Date(user.created_at).toLocaleDateString()}
                                </td>
                                <td className="px-6 py-4 whitespace-nowrap text-center text-sm font-medium">
                                    {/* Admin accounts are managed by super admins only */}
                                    {!currentUser?.isSuperAdmin && user.role === 'admin' ? (
                                        <span className="text-xs text-gray-400">Super admin only</span>
                                    ) : (
                                        <div className="flex justify-center space-x-2">
                                            <button
                                                onClick={() => handleOpenEditModal(user)}
                                                className="text-blue-600 hover:text-blue-900"
                                                title="Edit User"
                                            >
                                                <Pencil className="w-4 h-4" />
                                            </button>
                                            <button
                                                onClick={() => handleOpenResetModal(user)}
                                                className="text-yellow-600 hover:text-yellow-900"
                                                title="Reset Password"
                                            >
                                                <Key className="w-4 h-4" />
                                            </button>
                                            {currentUser?.isSuperAdmin && user.role === 'admin' && (
                                                <button
                                                    onClick={() => handleToggleMfaRequired(user)}
                                                    className={user.mfa_required ? 'text-green-600 hover:text-green-900' : 'text-gray-500 hover:text-gray-800'}
                                                    title={user.mfa_required ? `Stop requiring MFA for ${user.username}` : `Require MFA for ${user.username}`}
                                                >
                                                    <ShieldCheck className="w-4 h-4" />
                                                </button>
                                            )}
                                            <button
                                                onClick={() => handleDeleteClick(user)}
                                                className={`${user.is_super_admin
                                                    ? 'text-gray-400 cursor-not-allowed'
                                                    : 'text-red-600 hover:text-red-900'
                                                    }`}
                                                disabled={user.is_super_admin}
                                                title={user.is_super_admin ? "Cannot delete super admin users" : "Delete User"}
                                            >
                                                <Trash2 className="w-4 h-4" />
                                            </button>
                                        </div>
                                    )}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            {/* Create/Edit User Modal */}
            {isModalOpen && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50">
                    <div className="bg-white rounded-lg p-8 max-w-md w-full relative">
                        <button
                            onClick={() => setIsModalOpen(false)}
                            className="absolute top-4 right-4 text-gray-400 hover:text-gray-600"
                        >
                            <X className="w-6 h-6" />
                        </button>
                        <div className="flex items-center mb-6">
                            <UserPlus className="w-6 h-6 text-blue-600 mr-2" />
                            <h3 className="text-lg font-bold">{editingUser ? 'Edit User' : 'Add New User'}</h3>
                        </div>
                        <form onSubmit={handleSubmit} className="space-y-4">
                            <div>
                                <label className="block text-sm font-medium text-gray-700">Username</label>
                                <input
                                    type="text"
                                    value={formData.username}
                                    onChange={e => setFormData({ ...formData, username: e.target.value })}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2"
                                    required
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-700">Mobile Number</label>
                                <input
                                    type="tel"
                                    value={formData.mobile}
                                    onChange={e => setFormData({ ...formData, mobile: e.target.value })}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2"
                                />
                            </div>
                            {!editingUser && (
                                <div>
                                    <label className="block text-sm font-medium text-gray-700">Password</label>
                                    <input
                                        type="password"
                                        value={formData.password}
                                        onChange={e => setFormData({ ...formData, password: e.target.value })}
                                        className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2"
                                        required
                                        minLength={MIN_PASSWORD_LENGTH}
                                    />
                                </div>
                            )}
                            <div>
                                <label className="block text-sm font-medium text-gray-700">Role</label>
                                <select
                                    value={formData.role}
                                    onChange={e => setFormData({ ...formData, role: e.target.value })}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2 disabled:bg-gray-100"
                                >
                                    {/* Salesperson option - available to both admin and super admin (a super admin must go via Admin first) */}
                                    {!editingUser?.is_super_admin && <option value="salesperson">Salesperson</option>}

                                    {/* Admin option - only for super admins */}
                                    {currentUser?.isSuperAdmin && (
                                        <option value="admin">Admin</option>
                                    )}

                                    {/* Super Admin option - only for super admins */}
                                    {currentUser?.isSuperAdmin && (
                                        <option value="super_admin">Super Admin</option>
                                    )}
                                </select>
                                {editingUser?.is_super_admin && formData.role === 'admin' && (
                                    <p role="alert" className="mt-1 text-xs font-medium text-amber-700">
                                        {editingUser.username} will lose super admin rights as soon as you save: Audit Logs, MFA settings, creating admins and backdating rates.
                                    </p>
                                )}
                                {editingUser?.is_super_admin && formData.role !== 'admin' && (
                                    <p className="mt-1 text-xs text-gray-500">Choose Admin to remove this person's super admin rights.</p>
                                )}
                                {!currentUser?.isSuperAdmin && (
                                    <p className="mt-1 text-xs text-gray-500">
                                        You can only create salesperson users. Only super admins can create admin users.
                                    </p>
                                )}
                                {currentUser?.isSuperAdmin && (
                                    <p className="mt-1 text-xs text-blue-600">
                                        As a super admin, you can create super admin, admin and salesperson users.
                                    </p>
                                )}
                            </div>
                            {formData.role === 'salesperson' && (
                                <div>
                                    <label className="block text-sm font-medium text-gray-700">Shift Assignment</label>
                                    <select
                                        value={formData.shift_id}
                                        onChange={e => setFormData({ ...formData, shift_id: e.target.value })}
                                        className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2"
                                    >
                                        <option value="">— No shift assigned —</option>
                                        {shifts.map(shift => (
                                            <option key={shift.id} value={shift.id}>
                                                {shift.name} ({shift.login_time})
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            )}
                            {editingUser && (
                                <div className="flex items-center">
                                    <input
                                        type="checkbox"
                                        id="is_active"
                                        checked={formData.is_active}
                                        disabled={mustStayActive}
                                        onChange={e => setFormData({ ...formData, is_active: e.target.checked })}
                                        className="h-4 w-4 text-blue-600 focus:ring-blue-500 border-gray-300 rounded"
                                    />
                                    <label htmlFor="is_active" className="ml-2 block text-sm text-gray-900">
                                        Active Account
                                    </label>
                                    {mustStayActive && (
                                        <span className="ml-2 text-xs text-gray-500">Change to Admin to deactivate</span>
                                    )}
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
                                    {editingUser ? 'Update User' : 'Create User'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Reset Password Modal */}
            {isResetModalOpen && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50">
                    <div className="bg-white rounded-lg p-8 max-w-md w-full relative">
                        <button
                            onClick={() => setIsResetModalOpen(false)}
                            className="absolute top-4 right-4 text-gray-400 hover:text-gray-600"
                        >
                            <X className="w-6 h-6" />
                        </button>
                        <div className="flex items-center mb-6">
                            <Key className="w-6 h-6 text-yellow-600 mr-2" />
                            <h3 className="text-lg font-bold">Reset Password</h3>
                        </div>
                        <form onSubmit={handleResetPasswordSubmit} className="space-y-4">
                            <div>
                                <label className="block text-sm font-medium text-gray-700">New Password</label>
                                <input
                                    type="password"
                                    value={resetPasswordData.password}
                                    onChange={e => setResetPasswordData({ ...resetPasswordData, password: e.target.value })}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2"
                                    required
                                    minLength={MIN_PASSWORD_LENGTH}
                                    placeholder="Enter new password"
                                />
                            </div>
                            <div className="flex justify-end space-x-3 mt-6">
                                <button
                                    type="button"
                                    onClick={() => setIsResetModalOpen(false)}
                                    className="px-4 py-2 border border-gray-300 rounded-md text-gray-700 hover:bg-gray-50"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={submitting}
                                    className="px-4 py-2 bg-yellow-600 text-white rounded-md hover:bg-yellow-700 disabled:opacity-50"
                                >
                                    Reset Password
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
                confirmText={confirmation.confirmText || 'Delete'}
            />
        </div>
    );
};

export default Users;
