

const fieldClass = (hasError) => `w-full px-4 py-2 border rounded-lg focus:ring-2 outline-none transition-all ${
    hasError
        ? 'border-red-400 focus:ring-red-400 focus:border-red-400 bg-red-50'
        : 'border-gray-300 focus:ring-blue-500 focus:border-blue-500'
}`;

/** Username and password; shakes after a refused sign-in. */
const CredentialsForm = ({ username, password, hasError, shake, passwordRef, onUsername, onPassword, onSubmit }) => (
    <form
        onSubmit={onSubmit}
        className={`space-y-6 ${shake ? 'animate-[shake_0.5s_ease-in-out]' : ''}`}
        style={shake ? { animation: 'shake 0.5s ease-in-out' } : {}}
    >
        <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
                Username
            </label>
            <input
                type="text"
                value={username}
                onChange={(e) => onUsername(e.target.value)}
                className={fieldClass(hasError)}
                placeholder="Enter your username"
                required
            />
        </div>

        <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
                Password
            </label>
            <input
                ref={passwordRef}
                type="password"
                value={password}
                onChange={(e) => onPassword(e.target.value)}
                className={fieldClass(hasError)}
                placeholder="Enter your password"
                required
            />
        </div>

        <button
            type="submit"
            className="w-full bg-gradient-to-r from-[#4A90E2] to-[#2C5282] hover:from-[#2C5282] hover:to-[#1a3a5c] text-white font-semibold py-3 rounded-lg transition-all shadow-lg hover:shadow-xl"
        >
            Sign In
        </button>
    </form>
);

export default CredentialsForm;
