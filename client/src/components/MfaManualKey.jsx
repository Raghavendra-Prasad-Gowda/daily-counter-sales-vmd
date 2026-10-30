import { useState } from 'react';
import { Copy, Check } from 'lucide-react';

// The shared secret is part of the otpauth:// link the server sends along with the QR code.
const secretFrom = (otpauth) => {
    try {
        return new URL(otpauth).searchParams.get('secret') || '';
    } catch {
        return '';
    }
};

/**
 * "Can't scan?" fallback under an MFA QR code: the setup key to type into an authenticator app,
 * with a Copy button. Shows nothing when the otpauth link carries no secret.
 */
const MfaManualKey = ({ otpauth }) => {
    const [status, setStatus] = useState(''); // '' | 'copied' | 'failed'
    const secret = secretFrom(otpauth);
    if (!secret) return null;

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(secret);
            setStatus('copied');
        } catch {
            // Clipboard can be blocked (e.g. non-secure page); the key stays selectable to copy by hand.
            setStatus('failed');
        }
    };

    return (
        <div className="space-y-2 text-center">
            <p className="text-sm text-gray-600">Can't scan? Enter this setup key in your authenticator app (time-based).</p>
            <p aria-label="Setup key" className="select-all break-all font-mono text-base tracking-wider text-gray-900 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2">
                {secret.replace(/(.{4})/g, '$1 ').trim()}
            </p>
            <button
                type="button"
                onClick={copy}
                className="inline-flex items-center gap-2 px-3 py-1.5 text-sm font-medium border border-gray-300 rounded-md text-gray-700 hover:bg-gray-50"
            >
                {status === 'copied' ? <Check className="w-4 h-4 text-green-600" /> : <Copy className="w-4 h-4" />}
                {status === 'copied' ? 'Copied' : 'Copy key'}
            </button>
            {status === 'failed' && <p role="alert" className="text-xs text-amber-700">Could not copy automatically. Press and hold the key to copy it.</p>}
        </div>
    );
};

export default MfaManualKey;
