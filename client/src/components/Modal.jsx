import { useEffect } from 'react';
import { X } from 'lucide-react';

/**
 * The one dialog frame of the app: dimmed blurred backdrop, white card, title with a close (X) button.
 * `busy` — an action is running: the dialog cannot be closed.
 */
const Modal = ({ title, subtitle, onClose, busy = false, children }) => {
    useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape' && !busy) onClose(); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onClose, busy]);

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <div role="dialog" aria-modal="true" aria-label={title}
                className="relative bg-white rounded-xl shadow-xl w-full max-w-md max-h-[90vh] overflow-y-auto p-6">
                <button type="button" onClick={onClose} disabled={busy} aria-label="Close"
                    className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 disabled:opacity-50">
                    <X className="w-5 h-5" />
                </button>
                <h3 className="text-lg font-bold text-gray-900 pr-8">{title}</h3>
                {subtitle && <p className="mt-1 text-sm text-gray-500">{subtitle}</p>}
                <div className="mt-4">{children}</div>
            </div>
        </div>
    );
};

export default Modal;
