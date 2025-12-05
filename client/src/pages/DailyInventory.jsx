import { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import api from '../api/axios';
import InventoryForm from '../components/InventoryForm';
import { Calendar, Lock, Unlock } from 'lucide-react';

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

    const handleToggleLock = async () => {
        setLoading(true);
        try {
            if (lockStatus?.is_locked) {
                await api.delete(`/api/inventory/lock/${selectedDate}`);
            } else {
                await api.post(`/api/inventory/lock/${selectedDate}`);
            }
            await fetchLockStatus();
        } catch (error) {
            console.error('Error toggling lock:', error);
            alert('Failed to toggle lock status');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="space-y-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <h2 className="text-2xl font-bold text-gray-900">My Inventory</h2>
                    <p className="text-gray-500">Manage your stock entries for {new Date(selectedDate).toLocaleDateString()}</p>
                </div>

                <div className="flex items-center gap-2">
                    <div className="flex items-center space-x-2 bg-white p-2 rounded-lg border border-gray-200 shadow-sm">
                        <Calendar className="w-5 h-5 text-gray-500" />
                        <input
                            type="date"
                            value={selectedDate}
                            max={maxDate}
                            onChange={(e) => setSelectedDate(e.target.value)}
                            className="outline-none text-gray-700 font-medium"
                        />
                    </div>

                    {user?.roles === 'admin' && lockStatus && (
                        <button
                            onClick={handleToggleLock}
                            disabled={loading}
                            className={`flex items-center gap-2 px-4 py-2 rounded-lg font-medium transition-colors ${lockStatus.is_locked
                                ? 'bg-red-600 hover:bg-red-700 text-white'
                                : 'bg-green-600 hover:bg-green-700 text-white'
                                } disabled:opacity-50`}
                        >
                            {lockStatus.is_locked ? (
                                <><Unlock className="w-4 h-4" /> Unlock</>
                            ) : (
                                <><Lock className="w-4 h-4" /> Lock</>
                            )}
                        </button>
                    )}
                </div>
            </div>


            {lockStatus && (
                lockStatus.is_locked ? (
                    <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-2 rounded-lg flex items-center gap-2">
                        <Lock className="w-4 h-4" />
                        <span className="font-medium">This inventory sheet is locked</span>
                    </div>
                ) : lockStatus.is_past_deadline && user?.roles !== 'admin' ? (
                    <div className="bg-yellow-50 border border-yellow-200 text-yellow-700 px-4 py-2 rounded-lg">
                        <span className="font-medium">This inventory sheet is past the 11:59 PM deadline and is read-only</span>
                    </div>
                ) : null
            )}

            <InventoryForm date={selectedDate} lockStatus={lockStatus} onSave={fetchLockStatus} />
        </div>
    );
};

export default DailyInventory;
