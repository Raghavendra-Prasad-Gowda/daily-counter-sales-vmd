import React, { useEffect } from 'react';
import { AlertCircle, CheckCircle, X } from 'lucide-react';

const Notification = ({ type = 'info', message, onClose, duration = 5000 }) => {
    useEffect(() => {
        if (duration && onClose) {
            const timer = setTimeout(onClose, duration);
            return () => clearTimeout(timer);
        }
    }, [duration, onClose]);

    if (!message) return null;

    const styles = {
        success: 'bg-green-50 text-green-800 border-green-200',
        error: 'bg-red-50 text-red-800 border-red-200',
        info: 'bg-blue-50 text-blue-800 border-blue-200',
        warning: 'bg-amber-50 text-amber-800 border-amber-200'
    };

    const icons = {
        success: CheckCircle,
        error: AlertCircle,
        info: AlertCircle,
        warning: AlertCircle
    };

    const Icon = icons[type];

    return (
        <div className={`fixed top-4 right-4 z-50 flex items-center p-4 rounded-lg border shadow-lg max-w-sm w-full animate-in slide-in-from-top-2 fade-in duration-300 ${styles[type]}`}>
            <Icon className="w-5 h-5 flex-shrink-0 mr-3" />
            <p className="text-sm font-medium flex-1 mr-2">{message}</p>
            {onClose && (
                <button onClick={onClose} className="p-1 hover:bg-black/5 rounded-full transition-colors">
                    <X className="w-4 h-4" />
                </button>
            )}
        </div>
    );
};

export default Notification;
