import { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import api from '../api/axios';
import InventoryForm from '../components/InventoryForm';
import { Lock, Unlock } from 'lucide-react';
import Notification from '../components/Notification';
import ConfirmationModal from '../components/ConfirmationModal';
import { getIndiaDate } from '../utils/dateUtils';
import PageHeader from '../components/PageHeader';
import BusyOverlay from '../components/BusyOverlay';
import SheetBanners from '../components/daily/SheetBanners';
import ShiftStatusPanel from '../components/daily/ShiftStatusPanel';
import { useSheetLocks } from '../hooks/useSheetLocks';

const DailyInventory = () => {
    const { user } = useAuth();
    const [selectedDate, setSelectedDate] = useState(getIndiaDate());
    const [maxDate] = useState(getIndiaDate());
    const [loading, setLoading] = useState(false);
    const [dailyTotal, setDailyTotal] = useState(0);
    const [notification, setNotification] = useState(null);
    const [confirmation, setConfirmation] = useState({ isOpen: false });
    const [isDirty, setIsDirty] = useState(false);
    const { lockStatus, shiftLocks, fetchLockStatus, prevShiftBanner, dismissBanner } = useSheetLocks(
        selectedDate, user, (message) => setNotification({ type: 'error', message }));

    // Warn before closing/refreshing with unsaved changes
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

    // ── Day-level lock toggle (admin only) ───────────────────────────────────
    const handleToggleLock = () => {
        const isLocking = !lockStatus?.is_locked;
        const message = isLocking && isDirty
            ? '⚠️ YOU HAVE UNSAVED CHANGES! These will be LOST if you lock now without saving first. Are you sure you want to lock and discard your current edits?'
            : `Are you sure you want to ${isLocking ? 'lock' : 'unlock'} this inventory sheet?`;

        setConfirmation({
            isOpen: true,
            title: isLocking ? 'Lock Sheet' : 'Unlock Sheet',
            message,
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
        } catch {
            setNotification({ type: 'error', message: 'Failed to toggle lock status' });
        } finally {
            setLoading(false);
            setConfirmation({ ...confirmation, isOpen: false });
        }
    };

    // ── Per-shift lock / unlock (admin only) — stock entries and customer credit are separate locks ──
    const SCOPE_LABEL = { stock: 'stock entries', credit: 'customer credit' };
    const SCOPE_EFFECT = {
        stock: 'edit and re-submit their stock entries',
        credit: 'record customer credit and payments'
    };

    const handleShiftLockChange = (shiftId, shiftName, scope, lock) => {
        const label = SCOPE_LABEL[scope];
        setConfirmation({
            isOpen: true,
            title: `${lock ? 'Lock' : 'Unlock'} ${shiftName} — ${label.replace(/^./, c => c.toUpperCase())}`,
            message: lock
                ? `Lock ${label} for the ${shiftName} shift? The salesperson will no longer be able to ${SCOPE_EFFECT[scope]}.`
                : `Unlock ${label} for the ${shiftName} shift so the salesperson can ${SCOPE_EFFECT[scope]}? Their other lock is not changed.`,
            action: () => confirmShiftLockChange(shiftId, scope, lock),
            isDanger: lock,
            confirmText: `Yes, ${lock ? 'Lock' : 'Unlock'} ${scope === 'stock' ? 'Stock' : 'Credit'}`
        });
    };

    const confirmShiftLockChange = async (shiftId, scope, lock) => {
        setLoading(true);
        const url = `/api/inventory/lock/shift-lock/${selectedDate}/${shiftId}?scope=${scope}`;
        try {
            if (lock) await api.post(url);
            else await api.delete(url);
            setNotification({ type: 'success', message: `${SCOPE_LABEL[scope].replace(/^./, c => c.toUpperCase())} ${lock ? 'locked' : 'unlocked'} successfully` });
            await fetchLockStatus(null);
        } catch {
            setNotification({ type: 'error', message: `Failed to ${lock ? 'lock' : 'unlock'} ${SCOPE_LABEL[scope]}` });
        } finally {
            setLoading(false);
            setConfirmation({ ...confirmation, isOpen: false });
        }
    };

    const isAdmin = user?.role === 'admin';
    // The salesperson's own shift lock (if any)
    const myShiftLock = !isAdmin && user?.shift
        ? shiftLocks.find(sl => sl.shift_id === user.shift.id)
        : null;
    const myShiftIsLocked = myShiftLock?.is_locked ?? false;

    // Whether the previous shift has been finalized (5AM has no dependency → always true)
    const prevShiftFinalized = !user?.shift || user.shift.display_order <= 1
        ? true
        : (shiftLocks.find(sl => sl.display_order === user.shift.display_order - 1)?.is_locked ?? false);

    return (
        <div className="space-y-6">
            {loading && (
                <BusyOverlay />
            )}
            {/* Header */}
            <PageHeader title="Daily Sales Counter">
                {!isAdmin && user?.shift && (
                    <span className="text-sm font-medium bg-blue-100 text-blue-800 px-3 py-1 rounded-full">
                        {user.shift.name} Shift
                    </span>
                )}
            </PageHeader>

            {/* Date + Controls Bar */}
            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-4">
                <div className="flex flex-wrap items-center gap-3 w-full">
                    {/* Date picker */}
                    <div className="flex items-center gap-4">
                        <span className="text-sm font-medium text-gray-600">Select Date:</span>
                        <div className="flex items-center space-x-2 bg-white px-3 py-2 rounded-lg border border-gray-200 shadow-sm">
                            <input
                                type="date"
                                aria-label="Select date"
                                value={selectedDate}
                                max={maxDate}
                                onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                                className="outline-none text-gray-700 font-medium"
                            />
                        </div>
                    </div>

                    <div className="flex items-center gap-2 p-1.5 bg-blue-50/80 rounded-full px-4 border border-blue-100">
                        <span className="text-sm font-medium text-blue-600">Managing entries for</span>
                        <span className="text-sm font-bold text-blue-800">
                            {new Date(selectedDate).toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                        </span>
                    </div>

                    {/* Admin day-level lock */}
                    {isAdmin && lockStatus && (
                        <>
                            <div className="h-6 w-px bg-gray-300 hidden md:block" />
                            <div className="flex items-center gap-4">
                                <span className="text-sm font-medium text-gray-600">Day Lock:</span>
                                <button
                                    onClick={handleToggleLock}
                                    disabled={loading}
                                    className={`flex items-center gap-2 px-4 py-2 rounded-lg font-medium transition-colors ${lockStatus.is_locked
                                        ? 'bg-red-600 hover:bg-red-700 text-white'
                                        : 'bg-green-600 hover:bg-green-700 text-white'
                                        } disabled:opacity-50`}
                                >
                                    {lockStatus.is_locked
                                        ? <><Unlock className="w-4 h-4" /> Unlock Day</>
                                        : <><Lock className="w-4 h-4" /> Lock Day</>}
                                </button>
                            </div>
                        </>
                    )}
                </div>
            </div>

            <SheetBanners user={user} lockStatus={lockStatus} shiftLocks={shiftLocks} myShiftLock={myShiftLock}
                prevShiftBanner={prevShiftBanner} onDismiss={dismissBanner} />

            {/* Admin: Per-Shift Status Panel */}
            {isAdmin && shiftLocks.length > 0 && (
                <ShiftStatusPanel shiftLocks={shiftLocks} busy={loading} onChange={handleShiftLockChange} />
            )}

            {/* Inventory Form — only for salespersons */}
            {!isAdmin && (
                <div className="bg-white rounded-2xl border border-gray-200 shadow-md p-6">
                    <InventoryForm
                        date={selectedDate}
                        lockStatus={lockStatus}
                        shiftLocked={myShiftIsLocked}
                        userShift={user?.shift ?? null}
                        prevShiftFinalized={prevShiftFinalized}
                        onSave={fetchLockStatus}
                        onTotalCalculated={(totals) => setDailyTotal(totals.amount)}
                        onDirtyChange={setIsDirty}
                        renderActionsInBar={true}
                        dailyTotal={dailyTotal}
                    />
                </div>
            )}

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
