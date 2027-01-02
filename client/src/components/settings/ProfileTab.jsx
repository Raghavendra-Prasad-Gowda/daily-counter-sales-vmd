import { Save, Smartphone, Shield, Info, Pencil, X } from 'lucide-react';

const RoleName = ({ profile }) => (
    <>
        <span className="capitalize text-gray-700">
            {profile.role === 'salesperson' ? 'Salesperson' : 'Admin'}
        </span>
        {profile.is_super_admin && (
            <span className="ml-auto text-xs bg-purple-100 text-purple-700 px-2 py-1 rounded-full font-medium">
                Super Admin
            </span>
        )}
    </>
);

const ProfileDetails = ({ profile }) => (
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
                <RoleName profile={profile} />
            </div>
        </div>
    </div>
);

const ProfileForm = ({ profile, editProfile, setEditProfile, onSubmit, onCancel, loading }) => (
    <form onSubmit={onSubmit} className="space-y-4">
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
                <RoleName profile={profile} />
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
                onClick={onCancel}
                disabled={loading}
                className="flex items-center gap-2 px-6 py-2 bg-gray-100 text-gray-700 font-medium rounded-lg hover:bg-gray-200 focus:outline-none focus:ring-2 focus:ring-gray-400 focus:ring-offset-2 disabled:opacity-50 transition-colors"
            >
                <X className="w-4 h-4" />
                Cancel
            </button>
        </div>
    </form>
);

/** Who you are, with an edit mode. Salespersons can change only their mobile number. The page holds the values. */
const ProfileTab = ({ profile, editProfile, setEditProfile, isEditing, onEdit, onCancel, onSubmit, loading }) => (
    <div className="space-y-6 max-w-2xl">
        {/* Header with Edit Icon */}
        <div className="flex items-center justify-between">
            <h3 className="text-lg font-semibold text-gray-900">Profile Information</h3>
            {!isEditing && (
                <button
                    onClick={onEdit}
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

        {!isEditing && <ProfileDetails profile={profile} />}

        {isEditing && (
            <ProfileForm profile={profile} editProfile={editProfile} setEditProfile={setEditProfile}
                onSubmit={onSubmit} onCancel={onCancel} loading={loading} />
        )}
    </div>
);

export default ProfileTab;
