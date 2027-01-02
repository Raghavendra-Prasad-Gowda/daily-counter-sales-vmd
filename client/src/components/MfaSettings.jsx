import { useState, useEffect, useRef } from 'react';
import api from '../api/axios';
import MfaManualKey from './MfaManualKey';
import { errorMessage } from '../utils/apiError';

/**
 * Self-service MFA for the signed-in super admin (Settings → Security).
 * Enroll: QR → confirm a 6-digit code → backup codes shown once.
 * Disable: requires the account password.
 */
const MfaSettings = ({ onNotify }) => {
    const [status, setStatus] = useState(null); // null while loading, else { mfaEnabled }
    const [enrollment, setEnrollment] = useState(null); // { qrCodeDataUrl, otpauth }
    const [code, setCode] = useState('');
    const [backupCodes, setBackupCodes] = useState(null);
    const [showDisable, setShowDisable] = useState(false);
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);

    // The parent passes a fresh callback every render; keep the latest in a ref
    // so the status fetch runs once, not on every parent re-render.
    const notifyRef = useRef(onNotify);
    useEffect(() => { notifyRef.current = onNotify; });

    useEffect(() => {
        api.get('/api/mfa/status')
            .then((res) => setStatus(res.data))
            .catch(() => notifyRef.current('Failed to load MFA status', 'error'));
    }, []);

    const fail = (err, fallback) => onNotify(errorMessage(err, fallback), 'error');

    const startSetup = async () => {
        setBusy(true);
        try {
            const res = await api.post('/api/mfa/setup');
            setEnrollment(res.data);
            setCode('');
        } catch (err) {
            fail(err, 'Failed to start MFA setup');
        } finally {
            setBusy(false);
        }
    };

    const confirm = async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
            const res = await api.post('/api/mfa/confirm', { code });
            setBackupCodes(res.data.backupCodes);
            setEnrollment(null);
            setStatus({ mfaEnabled: true });
            onNotify('MFA enabled successfully', 'success');
        } catch (err) {
            fail(err, 'Invalid code. Please try again.');
        } finally {
            setBusy(false);
        }
    };

    const disable = async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
            await api.post('/api/mfa/disable', { password });
            setStatus({ mfaEnabled: false });
            setShowDisable(false);
            setPassword('');
            setBackupCodes(null);
            onNotify('MFA disabled', 'success');
        } catch (err) {
            fail(err, 'Failed to disable MFA');
        } finally {
            setBusy(false);
        }
    };

    if (!status) return <p className="text-sm text-gray-500">Loading…</p>;

    return (
        <div className="space-y-6 max-w-2xl">
            <div>
                <h3 className="text-lg font-semibold text-gray-900">Two-factor authentication</h3>
                <p className="text-sm text-gray-600 mt-1">
                    Adds a code from an authenticator app to your sign-in. You can also require it for other admins from the Users page.
                </p>
            </div>

            {backupCodes && (
                <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg space-y-2">
                    <p className="text-sm font-semibold text-amber-900">Save your backup codes — they will not be shown again</p>
                    <ul className="grid grid-cols-2 gap-2 font-mono text-sm" aria-label="Backup codes">
                        {backupCodes.map((c) => <li key={c}>{c}</li>)}
                    </ul>
                    <button type="button" onClick={() => setBackupCodes(null)} className="text-sm text-amber-800 underline">
                        I've saved them
                    </button>
                </div>
            )}

            {enrollment ? (
                <form onSubmit={confirm} className="space-y-4">
                    <p className="text-sm text-gray-600">Scan this QR code with your authenticator app, then enter the 6-digit code it shows.</p>
                    <img src={enrollment.qrCodeDataUrl} alt="MFA enrollment QR code" className="w-44 h-44 border border-gray-200 rounded-lg" />
                    <MfaManualKey otpauth={enrollment.otpauth} />
                    <div>
                        <label htmlFor="mfaConfirmCode" className="block text-sm font-medium text-gray-700 mb-1">6-digit code</label>
                        <input
                            id="mfaConfirmCode"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            value={code}
                            onChange={(e) => setCode(e.target.value)}
                            className="w-48 px-4 py-2 border border-gray-300 rounded-lg tracking-widest"
                        />
                    </div>
                    <div className="flex gap-2">
                        <button type="submit" disabled={code.length !== 6 || busy} className="px-4 py-2 bg-blue-600 text-white rounded-lg disabled:opacity-50">
                            Confirm & enable
                        </button>
                        <button type="button" onClick={() => setEnrollment(null)} className="px-4 py-2 text-gray-600">Cancel</button>
                    </div>
                </form>
            ) : status.mfaEnabled ? (
                <div className="space-y-3">
                    <p className="text-sm font-medium text-green-700">MFA is enabled on your account</p>
                    {showDisable ? (
                        <form onSubmit={disable} className="space-y-3">
                            <label htmlFor="mfaDisablePassword" className="block text-sm font-medium text-gray-700">Confirm your password</label>
                            <input
                                id="mfaDisablePassword"
                                type="password"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                className="w-64 px-4 py-2 border border-gray-300 rounded-lg"
                            />
                            <div className="flex gap-2">
                                <button type="submit" disabled={!password || busy} className="px-4 py-2 bg-red-600 text-white rounded-lg disabled:opacity-50">
                                    Disable MFA
                                </button>
                                <button type="button" onClick={() => { setShowDisable(false); setPassword(''); }} className="px-4 py-2 text-gray-600">Cancel</button>
                            </div>
                        </form>
                    ) : (
                        <button type="button" onClick={() => setShowDisable(true)} className="px-4 py-2 text-red-600 bg-red-50 rounded-lg hover:bg-red-100">
                            Disable MFA
                        </button>
                    )}
                </div>
            ) : (
                <button type="button" onClick={startSetup} disabled={busy} className="px-4 py-2 bg-blue-600 text-white rounded-lg disabled:opacity-50">
                    Enable MFA
                </button>
            )}
        </div>
    );
};

export default MfaSettings;
