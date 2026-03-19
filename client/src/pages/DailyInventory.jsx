import { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import api from '../api/axios';
import InventoryForm from '../components/InventoryForm';
import { Calendar, Lock, Unlock, IndianRupee } from 'lucide-react';
import Notification from '../components/Notification';
import ConfirmationModal from '../components/ConfirmationModal';

import { getIndiaDate } from '../utils/dateUtils';

const DailyInventory = () => {
    const { user } = useAuth();
    const [selectedDate, setSelectedDate] = useState(getIndiaDate());
    const [maxDate, setMaxDate] = useState(getIndiaDate());
    const [lockStatus, setLockStatus] = useState(null);
    const [loading, setLoading] = useState(false);
    const [dailyTotal, setDailyTotal] = useState(0);
    const [notification, setNotification] = useState(null);
    const [confirmation, setConfirmation] = useState({ isOpen: false });
    const [isDirty, setIsDirty] = useState(false);

    const fetchLockStatus = async (signal) => {
        try {
            const res = await api.get(`/api/inventory/lock/${selectedDate}`, signal ? { signal } : {});
            setLockStatus(res.data);
        } catch (error) {
            if (error.name !== 'CanceledError' && error.name !== 'AbortError') {
                setNotification({ type: 'error', message: 'Failed to fetch lock status. Please refresh.' });
            }
        }
    };

    useEffect(() => {
        const controller = new AbortController();
        fetchLockStatus(controller.signal);
        return () => controller.abort();
    }, [selectedDate]);

    // Warn the user before closing/refreshing with unsaved inventory changes
    useEffect(() => {
        const handleBeforeUnload = (e) => {
            if (isDirty) {
                e.preventDefault();
                e.returnValue = 'You have unsaved changes. Are you sure you want to leave?';
            }
        };
        window.addEventListener('beforeunload', handleBeforeUnload);
        return () => window.removeEventListener('beforeunload', handleBeforeUnload);
    }, [isDirty]);

    const handleToggleLock = () => {
        const isLocking = !lockStatus?.is_locked;
        
        // If locking and there are unsaved changes, warn the user
        const message = isLocking && isDirty
            ? "⚠️ YOU HAVE UNSAVED CHANGES! These will be LOST if you lock now without saving first. Are you sure you want to lock and discard your current edits?"
            : `Are you sure you want to ${isLocking ? 'lock' : 'unlock'} this inventory sheet?`;

        setConfirmation({
            isOpen: true,
            title: isLocking ? 'Lock Sheet' : 'Unlock Sheet',
            message: message,
            action: confirmLockAction,
            isDanger: isLocking, 
            confirmText: isLocking ? (isDirty ? 'Yes, Lock & Discard' : 'Yes, Lock') : 'Yes, Unlock'
        });
    };

    const confirmLockAction = async () => {
        setLoading(true);
        try {
            if (lockStatus?.is_locked) {
                await api.delete(`/api/inventory/lock/${selectedDate}`);
                setNotification({ type: 'success', message: 'Sheet unlocked successfully' });
            } else {
                await api.post(`/api/inventory/lock/${selectedDate}`);
                setNotification({ type: 'success', message: 'Sheet locked successfully' });
            }
            await fetchLockStatus(null);
        } catch (error) {
            console.error('Error toggling lock:', error);
            setNotification({ type: 'error', message: 'Failed to toggle lock status' });
        } finally {
            setLoading(false);
            setConfirmation({ ...confirmation, isOpen: false });
        }
    };

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-6 flex flex-col items-center gap-6">
                <div className="flex flex-col items-center gap-2">
                    <h2 className="text-3xl font-extrabold text-gray-900">
                        Daily Counter Sales
                    </h2>
                </div>
            </div>

            {/* Date Bar */}
            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-4 flex flex-col items-start gap-4">
                <div className="flex flex-wrap items-center gap-3 w-full">
                    <div className="flex items-center gap-4">
                        <span className="text-sm font-medium text-gray-600">Select Date:</span>
                        <div className="flex items-center space-x-2 bg-white px-3 py-2 rounded-lg border border-gray-200 shadow-sm">
                            <input
                                type="date"
                                value={selectedDate}
                                max={maxDate}
                                onChange={(e) => setSelectedDate(e.target.value)}
                                className="outline-none text-gray-700 font-medium"
                            />
                        </div>
                    </div>

                    <div className="flex items-center gap-2 p-1.5 bg-blue-50/80 rounded-full px-4 border border-blue-100">
                        <span className="text-sm font-medium text-blue-600">Managing entries for</span>
                        <span className="text-sm font-bold text-blue-800">{new Date(selectedDate).toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</span>
                    </div>

                    {user?.role === 'admin' && lockStatus && (
                        <>
                            <div className="h-6 w-px bg-gray-300 hidden md:block"></div>
                            <div className="flex items-center gap-4">
                                <span className="text-sm font-medium text-gray-600">Inventory Action:</span>
                                <button
                                    onClick={handleToggleLock}
                                    disabled={loading}
                                    className={`flex items-center gap-2 px-4 py-2 rounded-lg font-medium transition-colors ${lockStatus.is_locked
                                        ? 'bg-red-600 hover:bg-red-700 text-white'
                                        : 'bg-green-600 hover:bg-green-700 text-white'
                                        } disabled:opacity-50`}
                                >
                                    {lockStatus.is_locked ? (
                                        <><Unlock className="w-4 h-4" /> Unlock Sheet</>
                                    ) : (
                                        <><Lock className="w-4 h-4" /> Lock Sheet</>
                                    )}
                                </button>
                            </div>
                        </>
                    )}
                </div>
            </div>

            {/* Lock Status Message */}
            {lockStatus && lockStatus.is_locked && (
                <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-2 rounded-lg flex items-center gap-2">
                    <Lock className="w-4 h-4" />
                    <span className="font-medium">This inventory sheet is locked</span>
                </div>
            )}

            {/* Table Container - Separate Box */}
            <div className="bg-white rounded-2xl border border-gray-200 shadow-md p-6">
                <InventoryForm
                    date={selectedDate}
                    lockStatus={lockStatus}
                    onSave={fetchLockStatus}
                    onTotalCalculated={(totals) => setDailyTotal(totals.amount)}
                    onDirtyChange={setIsDirty}
                    renderActionsInBar={true}
                    dailyTotal={dailyTotal}
                />
            </div>

            {notification && (
                <Notification
                    type={notification.type}
                    message={notification.message}
                    onClose={() => setNotification(null)}
                />
            )}

            <ConfirmationModal
                isOpen={confirmation.isOpen}
                onClose={() => setConfirmation({ ...confirmation, isOpen: false })}
                onConfirm={confirmation.action}
                title={confirmation.title}
                message={confirmation.message}
                isDanger={confirmation.isDanger}
                confirmText={confirmation.confirmText || 'Confirm'}
            />
        </div>
    );
};

export default DailyInventory;
