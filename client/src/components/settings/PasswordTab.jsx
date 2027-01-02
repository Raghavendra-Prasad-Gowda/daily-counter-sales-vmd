import { MIN_PASSWORD_LENGTH } from '../../utils/constants';
import { Lock, Eye, EyeOff } from 'lucide-react';

const PasswordField = ({ label, value, shown, onChange, onToggle, minLength, children }) => (
    <div>
        <label className="block text-sm font-medium text-gray-700 mb-2">
            {label}
        </label>
        <div className="relative">
            <input
                type={shown ? "text" : "password"}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                className="w-full px-4 py-2 pr-10 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                required
                minLength={minLength}
            />
            <button
                type="button"
                onClick={onToggle}
                className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-400 hover:text-gray-600"
            >
                {shown ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
        </div>
        {children}
    </div>
);

/** Change your own password. The page holds the values, so switching tabs keeps them. */
const PasswordTab = ({ values, onChange, shown, onShow, onSubmit, loading }) => (
    <form onSubmit={onSubmit} className="space-y-6 max-w-2xl">
        <div>
            <h3 className="text-lg font-semibold text-gray-900 mb-4">Change Password</h3>

            <div className="space-y-4">
                <PasswordField label="Current Password" value={values.currentPassword} shown={shown.current}
                    onChange={value => onChange({ ...values, currentPassword: value })}
                    onToggle={() => onShow({ ...shown, current: !shown.current })} />
                <PasswordField label="New Password" value={values.newPassword} shown={shown.new} minLength={MIN_PASSWORD_LENGTH}
                    onChange={value => onChange({ ...values, newPassword: value })}
                    onToggle={() => onShow({ ...shown, new: !shown.new })}>
                    <p className="mt-1 text-sm text-gray-500">Minimum {MIN_PASSWORD_LENGTH} characters</p>
                </PasswordField>
                <PasswordField label="Confirm New Password" value={values.confirmPassword} shown={shown.confirm}
                    onChange={value => onChange({ ...values, confirmPassword: value })}
                    onToggle={() => onShow({ ...shown, confirm: !shown.confirm })} />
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
);

export default PasswordTab;
