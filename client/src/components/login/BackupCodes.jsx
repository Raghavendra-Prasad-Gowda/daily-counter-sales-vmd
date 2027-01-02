

/** Shown once, right after a required MFA enrollment. */
const BackupCodes = ({ codes, onContinue }) => (
    <div className="space-y-4">
        <p className="text-sm font-semibold text-gray-800">MFA enabled — save your backup codes</p>
        <p className="text-sm text-gray-600">
            Each code works once if you lose access to your authenticator app. They will not be shown again.
        </p>
        <ul className="grid grid-cols-2 gap-2 font-mono text-sm bg-gray-50 border border-gray-200 rounded-lg p-3" aria-label="Backup codes">
            {codes.map((c) => <li key={c}>{c}</li>)}
        </ul>
        <button
            type="button"
            onClick={onContinue}
            className="w-full bg-gradient-to-r from-[#4A90E2] to-[#2C5282] text-white font-semibold py-3 rounded-lg"
        >
            I've saved my codes — continue
        </button>
    </div>
);

export default BackupCodes;
