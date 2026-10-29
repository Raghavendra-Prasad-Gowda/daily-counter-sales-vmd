import { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import api from '../api/axios';
import { MIN_PASSWORD_LENGTH } from '../utils/constants';
import { getIndiaDate } from '../utils/dateUtils';
import {
    User, Lock, Settings as SettingsIcon, Save, Eye, EyeOff,
    Smartphone, Shield, Info, Pencil, X
} from 'lucide-react';
import clsx from 'clsx';
import InventoryForm from '../components/InventoryForm';
import Notification from '../components/Notification';
import MfaSettings from '../components/MfaSettings';

const Settings = () => {
    const { user } = useAuth();
    const [activeTab, setActiveTab] = useState('profile');
    const [loading, setLoading] = useState(false);
    const [notification, setNotification] = useState(null);
    const [isEditingProfile, setIsEditingProfile] = useState(false);

    // Profile state
    const [profile, setProfile] = useState({
        username: '',
        mobile: '',
        role: '',
        is_super_admin: false
    });

    // Temporary profile state for editing
    const [editProfile, setEditProfile] = useState({
        username: '',
        mobile: ''
    });

    // Password state
    const [passwordData, setPasswordData] = useState({
        currentPassword: '',
        newPassword: '',
        confirmPassword: ''
    });
    const [showPasswords, setShowPasswords] = useState({
        current: false,
        new: false,
        confirm: false
    });

    // For layout tab - use today's date to show current inventory
    const today = getIndiaDate();

    useEffect(() => {
        fetchProfile();
    }, []);

    const fetchProfile = async () => {
        try {
            const response = await api.get('/api/settings/profile');
            setProfile(response.data);
            setEditProfile({
                username: response.data.username,
                mobile: response.data.mobile
            });
        } catch (error) {
            setNotification({ type: 'error', message: 'Failed to load profile. Please refresh.' });
        }
    };

    const handleEditProfile = () => {
        setEditProfile({
            username: profile.username,
            mobile: profile.mobile
        });
        setIsEditingProfile(true);
    };

    const handleCancelEdit = () => {
        setIsEditingProfile(false);
        setEditProfile({
            username: profile.username,
            mobile: profile.mobile
        });
    };

    const handleUpdateProfile = async (e) => {
        e.preventDefault();
        setLoading(true);
        try {
            await api.put('/api/settings/profile', {
                username: editProfile.username,
                mobile: editProfile.mobile
            });
            setProfile({
                ...profile,
                username: editProfile.username,
                mobile: editProfile.mobile
            });
            setIsEditingProfile(false);
            setNotification({ type: 'success', message: 'Profile updated successfully!' });
            setTimeout(() => setNotification(null), 3000);
        } catch (error) {
            setNotification({
                type: 'error',
                message: error.response?.data?.message || 'Failed to update profile'
            });
            setTimeout(() => setNotification(null), 3000);
        } finally {
            setLoading(false);
        }
    };

    const handleChangePassword = async (e) => {
        e.preventDefault();

        if (passwordData.newPassword !== passwordData.confirmPassword) {
            setNotification({ type: 'error', message: 'New passwords do not match' });
            setTimeout(() => setNotification(null), 3000);
            return;
        }

        if (passwordData.newPassword.length < MIN_PASSWORD_LENGTH) {
            setNotification({ type: 'error', message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` });
            setTimeout(() => setNotification(null), 3000);
            return;
        }

        setLoading(true);
        try {
            await api.post('/api/settings/change-password', {
                currentPassword: passwordData.currentPassword,
                newPassword: passwordData.newPassword
            });
            setNotification({ type: 'success', message: 'Password changed successfully!' });
            setPasswordData({ currentPassword: '', newPassword: '', confirmPassword: '' });
            setTimeout(() => setNotification(null), 3000);
        } catch (error) {
            setNotification({
                type: 'error',
                message: error.response?.data?.message || 'Failed to change password'
            });
            setTimeout(() => setNotification(null), 3000);
        } finally {
            setLoading(false);
        }
    };

    const tabs = [
        { id: 'profile', label: 'Profile', icon: User },
        { id: 'password', label: 'Password', icon: Lock },
        ...(user?.role === 'admin' && user?.isSuperAdmin ? [{ id: 'security', label: 'Security', icon: Shield }] : []),
        ...(user?.role === 'admin' ? [{ id: 'layout', label: 'Counter Layout', icon: SettingsIcon }] : [])
    ];

    return (
        <div className="space-y-6">
            {loading && (
                <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-sm">
                    <div className="bg-white rounded-2xl shadow-2xl px-10 py-8 flex flex-col items-center gap-4">
                        <span className="text-5xl animate-bounce">🥛</span>
                        <p className="text-blue-700 font-semibold text-base">Processing…</p>
                    </div>
                </div>
            )}
            {/* Header - Sticky */}
            <div className="sticky top-0 z-30 bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-6">
                <h2 className="text-3xl font-extrabold text-gray-900">Settings</h2>
                <p className="text-gray-600 mt-1">Manage your profile and application preferences</p>
            </div>

            {/* Notification */}
            {notification && (
                <Notification
                    type={notification.type}
                    message={notification.message}
                    onClose={() => setNotification(null)}
                />
            )}

            {/* Tabs - Sticky */}
            <div className="sticky top-[104px] z-20 bg-white rounded-xl shadow-sm border border-gray-200">
                <div className="border-b border-gray-200">
                    <nav className="flex gap-2 px-6" aria-label="Tabs">
                        {tabs.map((tab) => {
                            const Icon = tab.icon;
                            return (
                                <button
                                    key={tab.id}
                                    onClick={() => setActiveTab(tab.id)}
                                    className={clsx(
                                        "flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition-colors",
                                        activeTab === tab.id
                                            ? "border-blue-600 text-blue-600"
                                            : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
                                    )}
                                >
                                    <Icon className="w-4 h-4" />
                                    {tab.label}
                                </button>
                            );
                        })}
                    </nav>
                </div>

                <div className="p-6">
                    {/* Security (MFA) Tab — super admins only */}
                    {activeTab === 'security' && (
                        <MfaSettings
                            onNotify={(message, type) => {
                                setNotification({ type, message });
                                setTimeout(() => setNotification(null), 3000);
                            }}
                        />
                    )}

                    {/* Profile Tab */}
                    {activeTab === 'profile' && (
                        <div className="space-y-6 max-w-2xl">
                            {/* Header with Edit Icon */}
                            <div className="flex items-center justify-between">
                                <h3 className="text-lg font-semibold text-gray-900">Profile Information</h3>
                                {!isEditingProfile && (
                                    <button
                                        onClick={handleEditProfile}
                                        className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-blue-600 bg-blue-50 rounded-lg hover:bg-blue-100 transition-colors"
                                    >
                                        <Pencil className="w-4 h-4" />
                                        Edit Profile
                                    </button>
                                )}
                            </div>

                            {/* Info message for salesperson users */}
                            {profile.role === 'salesperson' && (
                                <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg">
                                    <p className="text-sm text-blue-700">
                                        <Info className="w-4 h-4 inline mr-1" />
                                        As a salesperson, you can update your mobile number and password. Contact an admin to change your username.
                                    </p>
                                </div>
                            )}

                            {/* Read-only View */}
                            {!isEditingProfile && (
                                <div className="space-y-4">
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 mb-2">
                                            Username
                                        </label>
                                        <div className="px-4 py-3 bg-gray-50 border border-gray-200 rounded-lg text-gray-900">
                                            {profile.username}
                                        </div>
                                    </div>

                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 mb-2">
                                            Mobile Number
                                        </label>
                                        <div className="flex items-center gap-2 px-4 py-3 bg-gray-50 border border-gray-200 rounded-lg text-gray-900">
                                            <Smartphone className="h-5 w-5 text-gray-400" />
                                            {profile.mobile || 'Not set'}
                                        </div>
                                    </div>

                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 mb-2">
                                            Role
                                        </label>
                                        <div className="flex items-center gap-2 px-4 py-3 bg-gray-50 border border-gray-200 rounded-lg">
                                            <Shield className="w-4 h-4 text-gray-500" />
                                            <span className="capitalize text-gray-700">
                                                {profile.role === 'salesperson' ? 'Salesperson' : profile.role === 'user' ? 'Store Manager' : 'Admin'}
                                            </span>
                                            {profile.is_super_admin && (
                                                <span className="ml-auto text-xs bg-purple-100 text-purple-700 px-2 py-1 rounded-full font-medium">
                                                    Super Admin
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* Edit Mode */}
                            {isEditingProfile && (
                                <form onSubmit={handleUpdateProfile} className="space-y-4">
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 mb-2">
                                            Username
                                            {profile.role === 'salesperson' && (
                                                <span className="ml-2 text-xs text-gray-500">(Read-only)</span>
                                            )}
                                        </label>
                                        <input
                                            type="text"
                                            value={editProfile.username}
                                            onChange={(e) => setEditProfile({ ...editProfile, username: e.target.value })}
                                            className={`w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none ${profile.role === 'salesperson' ? 'bg-gray-100 cursor-not-allowed' : ''
                                                }`}
                                            required
                                            disabled={profile.role === 'salesperson'}
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 mb-2">
                                            Mobile Number
                                        </label>
                                        <div className="relative">
                                            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                                                <Smartphone className="h-5 w-5 text-gray-400" />
                                            </div>
                                            <input
                                                type="tel"
                                                value={editProfile.mobile || ''}
                                                onChange={(e) => setEditProfile({ ...editProfile, mobile: e.target.value })}
                                                className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                                                placeholder="+91 1234567890"
                                            />
                                        </div>
                                    </div>

                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 mb-2">
                                            Role
                                        </label>
                                        <div className="flex items-center gap-2 px-4 py-2 bg-gray-50 border border-gray-200 rounded-lg">
                                            <Shield className="w-4 h-4 text-gray-500" />
                                            <span className="capitalize text-gray-700">
                                                {profile.role === 'salesperson' ? 'Salesperson' : profile.role === 'user' ? 'Store Manager' : 'Admin'}
                                            </span>
                                            {profile.is_super_admin && (
                                                <span className="ml-auto text-xs bg-purple-100 text-purple-700 px-2 py-1 rounded-full font-medium">
                                                    Super Admin
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    {/* Action Buttons */}
                                    <div className="flex items-center gap-3 pt-2">
                                        <button
                                            type="submit"
                                            disabled={loading}
                                            className="flex items-center gap-2 px-6 py-2 bg-blue-600 text-white font-medium rounded-lg hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:opacity-50 transition-colors"
                                        >
                                            <Save className="w-4 h-4" />
                                            {loading ? 'Saving...' : 'Save Changes'}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleCancelEdit}
                                            disabled={loading}
                                            className="flex items-center gap-2 px-6 py-2 bg-gray-100 text-gray-700 font-medium rounded-lg hover:bg-gray-200 focus:outline-none focus:ring-2 focus:ring-gray-400 focus:ring-offset-2 disabled:opacity-50 transition-colors"
                                        >
                                            <X className="w-4 h-4" />
                                            Cancel
                                        </button>
                                    </div>
                                </form>
                            )}
                        </div>
                    )}

                    {/* Password Tab */}
                    {activeTab === 'password' && (
                        <form onSubmit={handleChangePassword} className="space-y-6 max-w-2xl">
                            <div>
                                <h3 className="text-lg font-semibold text-gray-900 mb-4">Change Password</h3>

                                <div className="space-y-4">
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 mb-2">
                                            Current Password
                                        </label>
                                        <div className="relative">
                                            <input
                                                type={showPasswords.current ? "text" : "password"}
                                                value={passwordData.currentPassword}
                                                onChange={(e) => setPasswordData({ ...passwordData, currentPassword: e.target.value })}
                                                className="w-full px-4 py-2 pr-10 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                                                required
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setShowPasswords({ ...showPasswords, current: !showPasswords.current })}
                                                className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-400 hover:text-gray-600"
                                            >
                                                {showPasswords.current ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                            </button>
                                        </div>
                                    </div>

                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 mb-2">
                                            New Password
                                        </label>
                                        <div className="relative">
                                            <input
                                                type={showPasswords.new ? "text" : "password"}
                                                value={passwordData.newPassword}
                                                onChange={(e) => setPasswordData({ ...passwordData, newPassword: e.target.value })}
                                                className="w-full px-4 py-2 pr-10 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                                                required
                                                minLength={MIN_PASSWORD_LENGTH}
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setShowPasswords({ ...showPasswords, new: !showPasswords.new })}
                                                className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-400 hover:text-gray-600"
                                            >
                                                {showPasswords.new ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                            </button>
                                        </div>
                                        <p className="mt-1 text-sm text-gray-500">Minimum {MIN_PASSWORD_LENGTH} characters</p>
                                    </div>

                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 mb-2">
                                            Confirm New Password
                                        </label>
                                        <div className="relative">
                                            <input
                                                type={showPasswords.confirm ? "text" : "password"}
                                                value={passwordData.confirmPassword}
                                                onChange={(e) => setPasswordData({ ...passwordData, confirmPassword: e.target.value })}
                                                className="w-full px-4 py-2 pr-10 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                                                required
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setShowPasswords({ ...showPasswords, confirm: !showPasswords.confirm })}
                                                className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-400 hover:text-gray-600"
                                            >
                                                {showPasswords.confirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <button
                                type="submit"
                                disabled={loading}
                                className="flex items-center gap-2 px-6 py-2 bg-blue-600 text-white font-medium rounded-lg hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:opacity-50 transition-colors"
                            >
                                <Lock className="w-4 h-4" />
                                {loading ? 'Changing...' : 'Change Password'}
                            </button>
                        </form>
                    )}

                    {/* Layout Settings Tab (Admin Only) - Shows actual Daily Inventory */}
                    {activeTab === 'layout' && user?.role === 'admin' && (
                        <div className="space-y-6">
                            {/* Info Box - Sticky */}
                            <div className="sticky top-[220px] z-10 bg-blue-50 border border-blue-200 rounded-lg p-4 flex items-start gap-3">
                                <Info className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" />
                                <div>
                                    <h4 className="text-sm font-semibold text-blue-900">Drag and Drop to Reorder</h4>
                                    <p className="text-sm text-blue-700 mt-1">
                                        Use the grip handles (⋮⋮) to drag categories and products into your desired order.
                                        Click <strong>"Save Layout"</strong> button when you're done to save changes.
                                        All users will see the new order after you save.
                                    </p>
                                </div>
                            </div>

                            {/* Layout Editor */}
                            <div>
                                <h3 className="text-lg font-semibold text-gray-900 mb-2">Daily Sales Counter Layout</h3>
                                <p className="text-sm text-gray-600 mb-4">
                                    Customize the order by dragging and dropping, then click "Save Layout" to apply changes.
                                </p>

                                {/* Show the actual inventory table */}
                                <InventoryForm
                                    date={today}
                                    isAggregated={false}
                                    lockStatus={{ is_locked: false }}
                                    enableDragDrop={true}
                                    hideSaveButton={true}
                                    showLayoutSaveButton={true}
                                    readOnly={true}
                                    onSaveLayout={() => {
                                        setNotification({ type: 'success', message: 'Daily Sales Counter Layout saved successfully! All users will see the new order.' });
                                        setTimeout(() => setNotification(null), 4000);
                                    }}
                                />
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default Settings;
