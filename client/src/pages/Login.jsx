import { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import { AlertCircle } from 'lucide-react';
import VersionTag from '../components/VersionTag';
import PageLoader from '../components/PageLoader';
import MfaManualKey from '../components/MfaManualKey';

const Login = () => {
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [slowLoad, setSlowLoad] = useState(false);
    const [shake, setShake] = useState(false);
    const { login, verifyMfa, setupRequiredMfa, confirmRequiredMfa, finishSetup } = useAuth();

    // MFA steps. step: 'credentials' → 'verify' (enrolled admin) or 'setup'
    // (super admin required MFA on this account) → 'backup' (codes shown once).
    const [step, setStep] = useState('credentials');
    const [mfaToken, setMfaToken] = useState(null);
    const [mfaCode, setMfaCode] = useState('');
    const [mfaSubmitting, setMfaSubmitting] = useState(false);
    const [enrollment, setEnrollment] = useState(null); // { qrCodeDataUrl, otpauth }
    const [backupCodes, setBackupCodes] = useState([]);
    const [pendingSession, setPendingSession] = useState(null);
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

        if (result.mfaVerifyRequired) {
            setMfaToken(result.mfaToken);
            setStep('verify');
            return;
        }
        if (result.mfaSetupRequired) {
            setLoading(true);
            const setup = await setupRequiredMfa(result.mfaToken);
            setLoading(false);
            if (!setup.success) {
                setError(setup.message);
                setPassword('');
                return;
            }
            setMfaToken(result.mfaToken);
            setEnrollment({ qrCodeDataUrl: setup.qrCodeDataUrl, otpauth: setup.otpauth });
            setStep('setup');
            return;
        }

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

    const backToCredentials = () => {
        setStep('credentials');
        setMfaToken(null);
        setMfaCode('');
        setEnrollment(null);
        setPassword('');
        setError('');
    };

    const handleMfaSubmit = async (e) => {
        e.preventDefault();
        if (!mfaCode) return;
        setError('');
        setMfaSubmitting(true);

        if (step === 'verify') {
            const result = await verifyMfa(mfaToken, mfaCode.trim());
            setMfaSubmitting(false);
            if (result.success) {
                navigate('/');
                return;
            }
            setError(result.message);
            setMfaCode('');
            return;
        }

        const result = await confirmRequiredMfa(mfaToken, mfaCode.trim());
        setMfaSubmitting(false);
        if (result.success) {
            setBackupCodes(result.backupCodes);
            setPendingSession(result.session);
            setMfaCode('');
            setStep('backup');
            return;
        }
        setError(result.message);
        setMfaCode('');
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

                {step === 'backup' ? (
                    <div className="space-y-4">
                        <p className="text-sm font-semibold text-gray-800">MFA enabled — save your backup codes</p>
                        <p className="text-sm text-gray-600">
                            Each code works once if you lose access to your authenticator app. They will not be shown again.
                        </p>
                        <ul className="grid grid-cols-2 gap-2 font-mono text-sm bg-gray-50 border border-gray-200 rounded-lg p-3" aria-label="Backup codes">
                            {backupCodes.map((c) => <li key={c}>{c}</li>)}
                        </ul>
                        <button
                            type="button"
                            onClick={() => { finishSetup(pendingSession); navigate('/'); }}
                            className="w-full bg-gradient-to-r from-[#4A90E2] to-[#2C5282] text-white font-semibold py-3 rounded-lg"
                        >
                            I've saved my codes — continue
                        </button>
                    </div>
                ) : step !== 'credentials' ? (
                    <form onSubmit={handleMfaSubmit} className="space-y-6">
                        {step === 'setup' ? (
                            <div className="space-y-3 text-center">
                                <p className="text-sm text-gray-600">
                                    A super admin requires MFA on this account. Scan this QR code with an authenticator app, then enter the 6-digit code.
                                </p>
                                {enrollment?.qrCodeDataUrl && (
                                    <img src={enrollment.qrCodeDataUrl} alt="MFA enrollment QR code" className="mx-auto w-44 h-44 border border-gray-200 rounded-lg" />
                                )}
                                <MfaManualKey otpauth={enrollment?.otpauth} />
                            </div>
                        ) : (
                            <p className="text-sm text-gray-600 text-center">
                                Enter the 6-digit code from your authenticator app, or a backup code.
                            </p>
                        )}
                        <div>
                            <label htmlFor="mfaCode" className="block text-sm font-medium text-gray-700 mb-1">
                                {step === 'setup' ? '6-digit code' : 'Authentication code'}
                            </label>
                            <input
                                id="mfaCode"
                                type="text"
                                inputMode={step === 'setup' ? 'numeric' : 'text'}
                                autoComplete="one-time-code"
                                autoFocus
                                value={mfaCode}
                                onChange={(e) => { setMfaCode(e.target.value); setError(''); }}
                                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none tracking-widest"
                                placeholder={step === 'setup' ? '123456' : '123456 or XXXXX-XXXXX'}
                            />
                        </div>
                        <button
                            type="submit"
                            disabled={!mfaCode || mfaSubmitting}
                            className="w-full bg-gradient-to-r from-[#4A90E2] to-[#2C5282] text-white font-semibold py-3 rounded-lg disabled:opacity-50"
                        >
                            {mfaSubmitting ? 'Verifying…' : step === 'setup' ? 'Enable MFA & Sign In' : 'Verify'}
                        </button>
                        <button type="button" onClick={backToCredentials} className="w-full text-sm text-gray-500 hover:text-gray-700">
                            Back to sign in
                        </button>
                    </form>
                ) : (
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
                )}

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
