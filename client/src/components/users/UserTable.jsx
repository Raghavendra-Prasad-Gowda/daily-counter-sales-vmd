import { Trash2, Pencil, Key, Shield, ShieldCheck } from 'lucide-react';
import { formatShortDate } from '../../utils/dateUtils';

/** The accounts table. A regular admin sees admin accounts but gets no actions on them. */
const UserTable = ({ users, currentUser, onEdit, onResetPassword, onToggleMfa, onDelete }) => (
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
                {users.map((user) => (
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
                            {formatShortDate(user.created_at)}
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-center text-sm font-medium">
                            {/* Admin accounts are managed by super admins only */}
                            {!currentUser?.isSuperAdmin && user.role === 'admin' ? (
                                <span className="text-xs text-gray-400">Super admin only</span>
                            ) : (
                                <div className="flex justify-center space-x-2">
                                    <button
                                        onClick={() => onEdit(user)}
                                        className="text-blue-600 hover:text-blue-900"
                                        title="Edit User"
                                    >
                                        <Pencil className="w-4 h-4" />
                                    </button>
                                    <button
                                        onClick={() => onResetPassword(user)}
                                        className="text-yellow-600 hover:text-yellow-900"
                                        title="Reset Password"
                                    >
                                        <Key className="w-4 h-4" />
                                    </button>
                                    {currentUser?.isSuperAdmin && user.role === 'admin' && (
                                        <button
                                            onClick={() => onToggleMfa(user)}
                                            className={user.mfa_required ? 'text-green-600 hover:text-green-900' : 'text-gray-500 hover:text-gray-800'}
                                            title={user.mfa_required ? `Stop requiring MFA for ${user.username}` : `Require MFA for ${user.username}`}
                                        >
                                            <ShieldCheck className="w-4 h-4" />
                                        </button>
                                    )}
                                    <button
                                        onClick={() => onDelete(user)}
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
);

export default UserTable;
