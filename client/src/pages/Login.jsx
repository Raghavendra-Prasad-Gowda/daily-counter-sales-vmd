import { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import { AlertCircle } from 'lucide-react';
import VersionTag from '../components/VersionTag';
import PageLoader from '../components/PageLoader';
import BackupCodes from '../components/login/BackupCodes';
import MfaStep from '../components/login/MfaStep';
import CredentialsForm from '../components/login/CredentialsForm';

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
                    <BackupCodes codes={backupCodes} onContinue={() => { finishSetup(pendingSession); navigate('/'); }} />
                ) : step !== 'credentials' ? (
                    <MfaStep setup={step === 'setup'} enrollment={enrollment} code={mfaCode}
                        onCodeChange={(value) => { setMfaCode(value); setError(''); }}
                        submitting={mfaSubmitting} onSubmit={handleMfaSubmit} onBack={backToCredentials} />
                ) : (
                    <CredentialsForm username={username} password={password} hasError={Boolean(error)} shake={shake} passwordRef={passwordRef}
                        onUsername={(value) => { setUsername(value); setError(''); }}
                        onPassword={(value) => { setPassword(value); setError(''); }}
                        onSubmit={handleSubmit} />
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
