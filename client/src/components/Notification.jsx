import React, { useEffect } from 'react';
import { AlertCircle, CheckCircle, X } from 'lucide-react';

// Sanitize technical error messages to show user-friendly text
const sanitizeMessage = (message, type) => {
    if (type !== 'error') return message;

    const lower = (message || '').toLowerCase();
    const isTechnical = lower.includes('prisma') ||
        lower.includes('database') ||
        lower.includes('connector') ||
        lower.includes('fatal') ||
        lower.includes('econnrefused') ||
        lower.includes('timeout') ||
        lower.includes('internal server') ||
        lower.includes('network error') ||
        lower.includes('sql') ||
        lower.includes('connection');

    return isTechnical
        ? 'Unable to complete the action. The server is experiencing issues. Please try again in a few moments.'
        : message;
};

const Notification = ({ type = 'info', message, onClose, duration = 5000 }) => {
    useEffect(() => {
        if (duration && onClose) {
            const timer = setTimeout(onClose, duration);
            return () => clearTimeout(timer);
        }
    }, [duration, onClose]);

    if (!message) return null;

    const cleanMessage = sanitizeMessage(message, type);

    // Success: show full-screen overlay with animated checkmark
    if (type === 'success') {
        return (
            <>
                <style>{`
                    @keyframes nt-fadeIn {
                        from { opacity: 0; }
                        to { opacity: 1; }
                    }
                    @keyframes nt-popIn {
                        from { opacity: 0; transform: scale(0.8) translateY(20px); }
                        to { opacity: 1; transform: scale(1) translateY(0); }
                    }
                    @keyframes nt-scaleIn {
                        from { opacity: 0; transform: scale(0); }
                        to { opacity: 1; transform: scale(1); }
                    }
                `}</style>
                <div
                    className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 backdrop-blur-sm"
                    onClick={onClose}
                    style={{ animation: 'nt-fadeIn 0.2s ease-out' }}
                >
                    <div
                        className="bg-white rounded-3xl shadow-2xl p-8 mx-4 max-w-sm w-full text-center"
                        style={{ animation: 'nt-popIn 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275)' }}
                        onClick={e => e.stopPropagation()}
                    >
                        {/* Animated Checkmark Circle */}
                        <div
                            className="mx-auto w-20 h-20 bg-gradient-to-br from-green-400 to-emerald-600 rounded-full flex items-center justify-center shadow-lg mb-5"
                            style={{ animation: 'nt-scaleIn 0.5s cubic-bezier(0.175, 0.885, 0.32, 1.275) 0.1s both' }}
                        >
                            <CheckCircle className="w-10 h-10 text-white" strokeWidth={2.5} />
                        </div>

                        {/* Success Text */}
                        <h3 className="text-xl font-bold text-gray-900 mb-2">Success!</h3>
                        <p className="text-gray-500 text-sm mb-6">{cleanMessage}</p>

                        {/* Dismiss Button */}
                        <button
                            onClick={onClose}
                            className="px-8 py-2.5 bg-gradient-to-r from-green-500 to-emerald-600 text-white font-semibold rounded-xl hover:from-green-600 hover:to-emerald-700 transition-all shadow-md hover:shadow-lg active:scale-95"
                        >
                            OK
                        </button>
                    </div>
                </div>
            </>
        );
    }

    // Error: show full-screen overlay with red alert icon
    if (type === 'error') {
        return (
            <>
                <style>{`
                    @keyframes nt-fadeIn {
                        from { opacity: 0; }
                        to { opacity: 1; }
                    }
                    @keyframes nt-popIn {
                        from { opacity: 0; transform: scale(0.8) translateY(20px); }
                        to { opacity: 1; transform: scale(1) translateY(0); }
                    }
                    @keyframes nt-scaleIn {
                        from { opacity: 0; transform: scale(0); }
                        to { opacity: 1; transform: scale(1); }
                    }
                `}</style>
                <div
                    className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 backdrop-blur-sm"
                    onClick={onClose}
                    style={{ animation: 'nt-fadeIn 0.2s ease-out' }}
                >
                    <div
                        className="bg-white rounded-3xl shadow-2xl p-8 mx-4 max-w-sm w-full text-center"
                        style={{ animation: 'nt-popIn 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275)' }}
                        onClick={e => e.stopPropagation()}
                    >
                        {/* Error Icon */}
                        <div
                            className="mx-auto w-20 h-20 bg-gradient-to-br from-red-400 to-red-600 rounded-full flex items-center justify-center shadow-lg mb-5"
                            style={{ animation: 'nt-scaleIn 0.5s cubic-bezier(0.175, 0.885, 0.32, 1.275) 0.1s both' }}
                        >
                            <AlertCircle className="w-10 h-10 text-white" strokeWidth={2.5} />
                        </div>

                        {/* Error Text */}
                        <h3 className="text-xl font-bold text-gray-900 mb-2">Something went wrong</h3>
                        <p className="text-gray-500 text-sm mb-6">{cleanMessage}</p>

                        {/* Dismiss Button */}
                        <button
                            onClick={onClose}
                            className="px-8 py-2.5 bg-gradient-to-r from-red-500 to-red-600 text-white font-semibold rounded-xl hover:from-red-600 hover:to-red-700 transition-all shadow-md hover:shadow-lg active:scale-95"
                        >
                            OK
                        </button>
                    </div>
                </div>
            </>
        );
    }

    // Warning / Info: show fixed toast at top of screen (less critical)
    const styles = {
        info: 'bg-blue-600 text-white',
        warning: 'bg-amber-500 text-white'
    };

    return (
        <>
            <style>{`
                @keyframes nt-slideDown {
                    from { opacity: 0; transform: translate(-50%, -100%); }
                    to { opacity: 1; transform: translate(-50%, 0); }
                }
            `}</style>
            <div
                className={`fixed top-6 left-1/2 -translate-x-1/2 z-[100] px-6 py-4 rounded-xl shadow-2xl flex items-center gap-3 max-w-md w-[90%] ${styles[type] || styles.info}`}
                style={{ animation: 'nt-slideDown 0.3s ease-out' }}
            >
                <div className="p-1.5 bg-white/20 rounded-full">
                    <AlertCircle className="w-5 h-5" />
                </div>
                <p className="text-sm font-semibold flex-1">{cleanMessage}</p>
                {onClose && (
                    <button onClick={onClose} className="p-1 hover:bg-white/20 rounded-full transition-colors">
                        <X className="w-4 h-4" />
                    </button>
                )}
            </div>
        </>
    );
};

export default Notification;
