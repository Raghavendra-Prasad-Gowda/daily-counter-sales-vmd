import { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import api from '../api/axios';
import { keepSession } from '../utils/session';
import { MIN_PASSWORD_LENGTH } from '../utils/constants';
import { getIndiaDate } from '../utils/dateUtils';
import { User, Lock, Settings as SettingsIcon, Shield } from 'lucide-react';
import clsx from 'clsx';
import Notification from '../components/Notification';
import MfaSettings from '../components/MfaSettings';
import PageHeader from '../components/PageHeader';
import BusyOverlay from '../components/BusyOverlay';
import { errorMessage } from '../utils/apiError';
import ProfileTab from '../components/settings/ProfileTab';
import PasswordTab from '../components/settings/PasswordTab';
import LayoutTab from '../components/settings/LayoutTab';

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
        } catch {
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
                message: errorMessage(error, 'Failed to update profile')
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
            const res = await api.post('/api/settings/change-password', {
                currentPassword: passwordData.currentPassword,
                newPassword: passwordData.newPassword
            });
            // The change ends every session; this one carries on with the new token
            keepSession(res.data?.accessToken);
            setNotification({ type: 'success', message: 'Password changed successfully!' });
            setPasswordData({ currentPassword: '', newPassword: '', confirmPassword: '' });
            setTimeout(() => setNotification(null), 3000);
        } catch (error) {
            setNotification({
                type: 'error',
                message: errorMessage(error, 'Failed to change password')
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
                <BusyOverlay />
            )}
            {/* Header - Sticky */}
            <PageHeader title="Settings" subtitle="Manage your profile and application preferences" />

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

                    {activeTab === 'profile' && (
                        <ProfileTab profile={profile} editProfile={editProfile} setEditProfile={setEditProfile} isEditing={isEditingProfile}
                            onEdit={handleEditProfile} onCancel={handleCancelEdit} onSubmit={handleUpdateProfile} loading={loading} />
                    )}

                    {activeTab === 'password' && (
                        <PasswordTab values={passwordData} onChange={setPasswordData} shown={showPasswords} onShow={setShowPasswords}
                            onSubmit={handleChangePassword} loading={loading} />
                    )}

                    {/* Layout Settings Tab (Admin Only) - Shows actual Daily Inventory */}
                    {activeTab === 'layout' && user?.role === 'admin' && (
                        <LayoutTab date={today} onSaved={() => {
                            setNotification({ type: 'success', message: 'Daily Sales Counter Layout saved successfully! All users will see the new order.' });
                            setTimeout(() => setNotification(null), 4000);
                        }} />
                    )}
                </div>
            </div>
        </div>
    );
};

export default Settings;
