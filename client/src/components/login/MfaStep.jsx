import MfaManualKey from '../MfaManualKey';

/** The second sign-in step: enter a code, after scanning the QR code when `setup`. */
const MfaStep = ({ setup, enrollment, code, onCodeChange, submitting, onSubmit, onBack }) => (
    <form onSubmit={onSubmit} className="space-y-6">
        {setup ? (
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
                {setup ? '6-digit code' : 'Authentication code'}
            </label>
            <input
                id="mfaCode"
                type="text"
                inputMode={setup ? 'numeric' : 'text'}
                autoComplete="one-time-code"
                autoFocus
                value={code}
                onChange={(e) => onCodeChange(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none tracking-widest"
                placeholder={setup ? '123456' : '123456 or XXXXX-XXXXX'}
            />
        </div>
        <button
            type="submit"
            disabled={!code || submitting}
            className="w-full bg-gradient-to-r from-[#4A90E2] to-[#2C5282] text-white font-semibold py-3 rounded-lg disabled:opacity-50"
        >
            {submitting ? 'Verifying…' : setup ? 'Enable MFA & Sign In' : 'Verify'}
        </button>
        <button type="button" onClick={onBack} className="w-full text-sm text-gray-500 hover:text-gray-700">
            Back to sign in
        </button>
    </form>
);

export default MfaStep;
