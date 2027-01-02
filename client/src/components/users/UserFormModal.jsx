import Modal from '../Modal';
import ModalActions from '../ModalActions';
import { MIN_PASSWORD_LENGTH } from '../../utils/constants';
import { FIELD_CLASS } from '../../utils/formStyles';

/** Add or edit an account. The page owns the values; this draws the form and the role rules. */
const UserFormModal = ({ editingUser, formData, setFormData, shifts, currentUser, submitting, onSubmit, onClose }) => {
    // The server refuses to deactivate a super admin until they are changed to Admin
    const mustStayActive = Boolean(editingUser?.is_active) && formData.role === 'super_admin';

    return (
        <Modal title={editingUser ? 'Edit User' : 'Add New User'} onClose={onClose}>
            <form onSubmit={onSubmit} className="space-y-4">
                    <div>
                        <label className="block text-sm font-medium text-gray-700">Username</label>
                        <input
                            type="text"
                            value={formData.username}
                            onChange={e => setFormData({ ...formData, username: e.target.value })}
                            className={FIELD_CLASS}
                            required
                        />
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-gray-700">Mobile Number</label>
                        <input
                            type="tel"
                            value={formData.mobile}
                            onChange={e => setFormData({ ...formData, mobile: e.target.value })}
                            className={FIELD_CLASS}
                        />
                    </div>
                    {!editingUser && (
                        <div>
                            <label className="block text-sm font-medium text-gray-700">Password</label>
                            <input
                                type="password"
                                value={formData.password}
                                onChange={e => setFormData({ ...formData, password: e.target.value })}
                                className={FIELD_CLASS}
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
                            className={`${FIELD_CLASS} disabled:bg-gray-100`}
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
                                className={FIELD_CLASS}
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
                    <ModalActions onCancel={onClose} disabled={submitting} submitLabel={editingUser ? 'Update User' : 'Create User'} />
                </form>
        </Modal>
    );
};

export default UserFormModal;
