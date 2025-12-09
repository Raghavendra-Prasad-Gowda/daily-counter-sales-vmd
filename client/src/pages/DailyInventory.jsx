import { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import api from '../api/axios';
import InventoryForm from '../components/InventoryForm';
import { Calendar, Lock, Unlock, IndianRupee } from 'lucide-react';
import Notification from '../components/Notification';
import ConfirmationModal from '../components/ConfirmationModal';

// Helper function to get current date in India/Chennai timezone
const getIndiaDate = () => {
    const now = new Date();
    // Get the date string in India timezone
    const indiaDateString = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    return indiaDateString; // Returns YYYY-MM-DD format
};

const DailyInventory = () => {
    const { user } = useAuth();
    const [selectedDate, setSelectedDate] = useState(getIndiaDate());
    const [maxDate, setMaxDate] = useState(getIndiaDate());
    const [lockStatus, setLockStatus] = useState(null);
    const [loading, setLoading] = useState(false);
    const [dailyTotal, setDailyTotal] = useState(0);
    const [notification, setNotification] = useState(null);
    const [confirmation, setConfirmation] = useState({ isOpen: false });

    const fetchLockStatus = async () => {
        try {
            const res = await api.get(`/api/inventory/lock/${selectedDate}`);
            setLockStatus(res.data);
        } catch (error) {
            console.error('Error fetching lock status:', error);
        }
    };

    useEffect(() => {
        fetchLockStatus();
    }, [selectedDate]);

    const handleToggleLock = () => {
        setConfirmation({
            isOpen: true,
            title: lockStatus?.is_locked ? 'Unlock Sheet' : 'Lock Sheet',
            message: `Are you sure you want to ${lockStatus?.is_locked ? 'unlock' : 'lock'} this inventory sheet?`,
            action: confirmLockAction,
            isDanger: lockStatus?.is_locked ? false : true, // Lock is "danger" (restricts edits), Unlock is safe? Or vice versa. Let's say Lock is standard, Unlock is danger? Usually "Locking" prevents edits so maybe green->red. Let's stick to simple logic: Toggle is significant.
            confirmText: `Yes, ${lockStatus?.is_locked ? 'Unlock' : 'Lock'}`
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
            await fetchLockStatus();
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
            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-6 flex flex-col items-center gap-6">
                <div className="flex flex-col items-center gap-2">
                    <h2 className="text-3xl font-extrabold text-gray-900">
                        Daily Counter Sales
                    </h2>
                </div>
            </div>

            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-6 flex flex-col items-start gap-6">
                <div className="flex flex-col md:flex-row md:items-center gap-6 w-full md:w-auto">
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

                    {user?.roles === 'admin' && lockStatus && (
                        <>
                            <div className="h-8 w-px bg-gray-300 hidden md:block"></div>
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

            <div className="bg-gradient-to-b from-white to-blue-50/50 rounded-2xl border border-blue-100 shadow-md p-6 space-y-6">
                <div>
                    <div className="flex items-center gap-4 bg-gradient-to-r from-blue-600 to-indigo-600 px-6 py-3 rounded-xl shadow-lg text-white transform transition-all hover:scale-105 duration-300 w-fit">
                        <div className="p-2 bg-white/20 rounded-lg backdrop-blur-sm">
                            <IndianRupee className="w-6 h-6 text-white" />
                        </div>
                        <div>
                            <p className="text-xs font-medium text-blue-100 uppercase tracking-widest">Total Sales</p>
                            <p className="text-2xl font-bold tracking-tight">
                                {dailyTotal.toLocaleString('en-IN', { style: 'currency', currency: 'INR' }).replace('₹', '')}
                            </p>
                        </div>
                    </div>
                </div>

                {lockStatus && (
                    lockStatus.is_locked ? (
                        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-2 rounded-lg flex items-center gap-2">
                            <Lock className="w-4 h-4" />
                            <span className="font-medium">This inventory sheet is locked</span>
                        </div>
                    ) : null
                )}


                <InventoryForm
                    date={selectedDate}
                    lockStatus={lockStatus}
                    onSave={fetchLockStatus}
                    onTotalCalculated={(totals) => setDailyTotal(totals.amount)}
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
