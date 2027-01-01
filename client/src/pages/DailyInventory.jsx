import { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import api from '../api/axios';
import InventoryForm from '../components/InventoryForm';
import { Calendar, Lock, Unlock, IndianRupee, CheckCircle, Clock, AlertTriangle } from 'lucide-react';
import Notification from '../components/Notification';
import ConfirmationModal from '../components/ConfirmationModal';

import { getIndiaDate } from '../utils/dateUtils';

const DailyInventory = () => {
    const { user } = useAuth();
    const [selectedDate, setSelectedDate] = useState(getIndiaDate());
    const [maxDate] = useState(getIndiaDate());
    const [lockStatus, setLockStatus] = useState(null);       // day-level lock
    const [shiftLocks, setShiftLocks] = useState([]);          // per-shift locks
    const [loading, setLoading] = useState(false);
    const [dailyTotal, setDailyTotal] = useState(0);
    const [notification, setNotification] = useState(null);
    const [confirmation, setConfirmation] = useState({ isOpen: false });
    const [isDirty, setIsDirty] = useState(false);
    // null | 'unlocked' | 'finalized'
    const [prevShiftBanner, setPrevShiftBanner] = useState(null);
    const prevShiftLocksRef = useRef([]);

    const fetchLockStatus = async (signal) => {
        try {
            const opts = signal ? { signal } : {};
            const [dayRes, shiftRes] = await Promise.all([
                api.get(`/api/inventory/lock/${selectedDate}`, opts),
                api.get(`/api/inventory/lock/shift-lock/${selectedDate}`, opts)
            ]);
            setLockStatus(dayRes.data);
            setShiftLocks(shiftRes.data);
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
        // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch per date; fetchLockStatus is recreated each render
    }, [selectedDate]);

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

    // Detect when previous shift lock status changes mid-session
    useEffect(() => {
        const isNonFirstShift = user?.shift && user.shift.display_order > 1;
        if (!isNonFirstShift || user?.role === 'admin') {
            prevShiftLocksRef.current = shiftLocks;
            return;
        }
        const prevLocks = prevShiftLocksRef.current;
        if (prevLocks.length > 0) {
            const prevLock = prevLocks.find(sl => sl.display_order === user.shift.display_order - 1);
            const currLock = shiftLocks.find(sl => sl.display_order === user.shift.display_order - 1);
            if (prevLock && !prevLock.is_locked && currLock?.is_locked) {
                // Previous shift just (re-)finalized → prompt reload to get updated opening stock
                setPrevShiftBanner('finalized');
            } else if (prevLock?.is_locked && currLock && !currLock.is_locked) {
                // Previous shift was just unlocked by admin for corrections
                setPrevShiftBanner('unlocked');
            }
        }
        prevShiftLocksRef.current = shiftLocks;
        // eslint-disable-next-line react-hooks/exhaustive-deps -- compare lock changes only; the user does not change within a session
    }, [shiftLocks]);

    // Poll shift lock status every 60 s for non-first-shift salespersons
    useEffect(() => {
        if (user?.role === 'admin') return;
        if (!user?.shift || user.shift.display_order <= 1) return;
        const interval = setInterval(() => fetchLockStatus(null), 60000);
        return () => clearInterval(interval);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- restart polling per date only; fetchLockStatus is recreated each render
    }, [selectedDate]);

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
                <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-sm">
                    <div className="bg-white rounded-2xl shadow-2xl px-10 py-8 flex flex-col items-center gap-4">
                        <span className="text-5xl animate-bounce">🥛</span>
                        <p className="text-blue-700 font-semibold text-base">Processing…</p>
                    </div>
                </div>
            )}
            {/* Header */}
            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-6 flex flex-col items-center gap-6">
                <div className="flex flex-col items-center gap-2">
                    <h2 className="text-3xl font-extrabold text-gray-900">Daily Sales Counter</h2>
                    {!isAdmin && user?.shift && (
                        <span className="text-sm font-medium bg-blue-100 text-blue-800 px-3 py-1 rounded-full">
                            {user.shift.name} Shift
                        </span>
                    )}
                </div>
            </div>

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

            {/* Day-level lock status banner */}
            {lockStatus?.is_locked && (
                <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-2 rounded-lg flex items-center gap-2">
                    <Lock className="w-4 h-4" />
                    <span className="font-medium">This inventory sheet is locked for the day</span>
                </div>
            )}

            {/* Salesperson: own shift lock banner */}
            {!isAdmin && myShiftIsLocked && (
                <div className="bg-orange-50 border border-orange-200 text-orange-700 px-4 py-2 rounded-lg flex items-center gap-2">
                    <CheckCircle className="w-4 h-4" />
                    <span className="font-medium">
                        Your shift has been submitted — stock entries are locked.
                        {myShiftLock?.locked_at && (
                            <span className="ml-2 text-sm font-normal">
                                Submitted at {new Date(myShiftLock.locked_at).toLocaleTimeString()}
                            </span>
                        )}
                        <span className="ml-2 text-sm font-normal">Contact admin if you need to edit.</span>
                    </span>
                </div>
            )}

            {/* Salesperson: stock editable again but customer credit still locked by admin */}
            {!isAdmin && myShiftLock && !myShiftIsLocked && myShiftLock.credit_locked && (
                <div className="bg-orange-50 border border-orange-200 text-orange-700 px-4 py-2 rounded-lg flex items-center gap-2">
                    <Lock className="w-4 h-4" />
                    <span className="font-medium">Customer credit is locked for your shift. Contact admin to unlock it.</span>
                </div>
            )}

            {/* Salesperson: previous shift not submitted warning */}
            {!isAdmin && user?.shift && user.shift.display_order > 1 && (() => {
                const prevShiftLock = shiftLocks.find(sl => sl.display_order === user.shift.display_order - 1);
                if (prevShiftLock && !prevShiftLock.is_locked) {
                    return (
                        <div className="bg-yellow-50 border border-yellow-200 text-yellow-700 px-4 py-2 rounded-lg flex items-center gap-2">
                            <AlertTriangle className="w-4 h-4" />
                            <span className="font-medium">
                                The {prevShiftLock.shift_name} shift has not submitted yet.
                                Your opening stock will be empty and you cannot finalize until they submit.
                            </span>
                        </div>
                    );
                }
                return null;
            })()}

            {/* Banner: previous shift unlocked by admin for corrections */}
            {prevShiftBanner === 'unlocked' && (
                <div className="bg-orange-50 border border-orange-300 text-orange-800 px-4 py-3 rounded-lg flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                        <AlertTriangle className="w-5 h-5 text-orange-600 flex-shrink-0" />
                        <span className="font-medium">
                            Admin has unlocked the previous shift for corrections. Your opening stock may change once they re-submit.
                            You cannot finalize until the previous shift is re-submitted.
                        </span>
                    </div>
                    <button
                        onClick={() => setPrevShiftBanner(null)}
                        className="px-3 py-1.5 bg-orange-200 text-orange-800 text-sm font-semibold rounded-lg hover:bg-orange-300 flex-shrink-0"
                    >
                        Dismiss
                    </button>
                </div>
            )}

            {/* Banner: previous shift (re-)finalized — reload to get updated opening stock */}
            {prevShiftBanner === 'finalized' && (
                <div className="bg-blue-50 border border-blue-300 text-blue-800 px-4 py-3 rounded-lg flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                        <AlertTriangle className="w-5 h-5 text-blue-600 flex-shrink-0" />
                        <span className="font-medium">
                            Previous shift has been finalized. Reload the page to get the updated opening stock.
                        </span>
                    </div>
                    <button
                        onClick={() => window.location.reload()}
                        className="px-4 py-1.5 bg-blue-600 text-white text-sm font-semibold rounded-lg hover:bg-blue-700 flex-shrink-0"
                    >
                        Reload Now
                    </button>
                </div>
            )}

            {/* Admin: Per-Shift Status Panel */}
            {isAdmin && shiftLocks.length > 0 && (
                <div className="bg-white rounded-2xl border border-gray-200 shadow-md p-6">
                    <h3 className="text-lg font-bold text-gray-800 mb-4">Shift Submission Status</h3>
                    <div className="flex flex-wrap gap-4">
                        {shiftLocks.map(sl => (
                            <div
                                key={sl.shift_id}
                                className={`flex-1 min-w-[200px] rounded-xl border p-4 ${sl.is_locked
                                    ? 'bg-green-50 border-green-200'
                                    : 'bg-gray-50 border-gray-200'
                                    }`}
                            >
                                <div className="flex items-center justify-between mb-2">
                                    <div>
                                        <span className="font-bold text-gray-800">{sl.shift_name}</span>
                                        <span className="ml-2 text-xs text-gray-500">({sl.login_time})</span>
                                    </div>
                                    {sl.is_locked
                                        ? <CheckCircle className="w-5 h-5 text-green-600" />
                                        : <Clock className="w-5 h-5 text-gray-400" />}
                                </div>

                                {sl.is_locked ? (
                                    <div className="text-xs text-green-700 mb-3">
                                        <p>Submitted</p>
                                        {sl.locked_at && <p>{new Date(sl.locked_at).toLocaleTimeString()}</p>}
                                        {sl.locked_by && <p>by {sl.locked_by.username}</p>}
                                    </div>
                                ) : sl.locked_by ? (
                                    <p className="text-xs text-orange-600 mb-3">Unlocked — open for re-editing</p>
                                ) : (
                                    <p className="text-xs text-gray-500 mb-3">Not yet submitted</p>
                                )}

                                <div className="space-y-2">
                                    {[
                                        { scope: 'stock', title: 'Stock entries', locked: sl.is_locked },
                                        { scope: 'credit', title: 'Customer credit', locked: sl.credit_locked }
                                    ].map(({ scope, title, locked }) => (
                                        <div key={scope} className="flex items-center justify-between gap-2">
                                            <span className={`text-xs font-medium ${locked ? 'text-red-700' : 'text-gray-600'}`}>
                                                {title}: {locked ? 'Locked' : 'Open'}
                                            </span>
                                            <button
                                                onClick={() => handleShiftLockChange(sl.shift_id, sl.shift_name, scope, !locked)}
                                                disabled={loading}
                                                aria-label={`${locked ? 'Unlock' : 'Lock'} ${title} for ${sl.shift_name}`}
                                                className={`text-xs px-3 py-1.5 rounded-lg font-medium disabled:opacity-50 flex items-center gap-1 ${locked
                                                    ? 'bg-orange-100 text-orange-700 hover:bg-orange-200'
                                                    : 'bg-blue-100 text-blue-700 hover:bg-blue-200'}`}
                                            >
                                                {locked ? <><Unlock className="w-3 h-3" /> Unlock</> : <><Lock className="w-3 h-3" /> Lock</>}
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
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
