import { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import { AlertCircle } from 'lucide-react';
import VersionTag from '../components/VersionTag';
import PageLoader from '../components/PageLoader';

const Login = () => {
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [slowLoad, setSlowLoad] = useState(false);
    const [shake, setShake] = useState(false);
    const { login } = useAuth();
    const navigate = useNavigate();
    const slowTimer = useRef(null);
    const passwordRef = useRef(null);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');
        setLoading(true);
        setSlowLoad(false);

        // After 8 seconds with no response, hint that the server is cold-starting
        slowTimer.current = setTimeout(() => setSlowLoad(true), 8000);

        const result = await login(username, password);

        clearTimeout(slowTimer.current);
        setLoading(false);
        setSlowLoad(false);

        if (result.success) {
            navigate('/');
        } else {
            setError(result.message || 'Incorrect credentials. Please try again.');
            setPassword('');
            setShake(true);
            setTimeout(() => setShake(false), 600);
            setTimeout(() => passwordRef.current?.focus(), 50);
        }
    };

    // Clean up timer if component unmounts mid-request
    useEffect(() => () => clearTimeout(slowTimer.current), []);

    if (loading) {
        return <PageLoader message={slowLoad ? 'Server is waking up…' : 'Signing in…'} />;
    }

    return (
        <div className="min-h-screen bg-gradient-to-br from-[#4A90E2] via-[#2C5282] to-[#1a3a5c] flex items-center justify-center p-4">
            <div className="max-w-md w-full bg-white rounded-2xl shadow-2xl p-8">
                <div className="text-center mb-8">
                    <div className="flex justify-center mb-4">
                        <span className="text-6xl">🥛</span>
                    </div>
                    <h1 className="text-3xl font-bold text-[#2C5282]">Vikas Milk Dairy</h1>
                    <h2 className="text-xl font-semibold text-[#4A90E2] mt-1">Sales Counter System</h2>
                    <p className="text-gray-500 mt-2">Sign in to your account</p>
                </div>

                {error && (
                    <div className="mb-4 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg flex items-center">
                        <AlertCircle className="w-5 h-5 mr-2" />
                        {error}
                    </div>
                )}

                <form
                    onSubmit={handleSubmit}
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
                            onChange={(e) => { setUsername(e.target.value); setError(''); }}
                            className={`w-full px-4 py-2 border rounded-lg focus:ring-2 outline-none transition-all ${
                                error
                                    ? 'border-red-400 focus:ring-red-400 focus:border-red-400 bg-red-50'
                                    : 'border-gray-300 focus:ring-blue-500 focus:border-blue-500'
                            }`}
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
                            onChange={(e) => { setPassword(e.target.value); setError(''); }}
                            className={`w-full px-4 py-2 border rounded-lg focus:ring-2 outline-none transition-all ${
                                error
                                    ? 'border-red-400 focus:ring-red-400 focus:border-red-400 bg-red-50'
                                    : 'border-gray-300 focus:ring-blue-500 focus:border-blue-500'
                            }`}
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

                <VersionTag className="text-center text-blue-100/80 mt-4" />

                <style>{`
                    @keyframes shake {
                        0%, 100% { transform: translateX(0); }
                        15%       { transform: translateX(-6px); }
                        30%       { transform: translateX(6px); }
                        45%       { transform: translateX(-4px); }
                        60%       { transform: translateX(4px); }
                        75%       { transform: translateX(-2px); }
                        90%       { transform: translateX(2px); }
                    }
                `}</style>


            </div>
        </div>
    );
};

export default Login;
