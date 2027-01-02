import api from '../api/axios';
import { useState, useEffect, useRef } from 'react';

/** The day's and each shift's locks for a date, and notice when the previous shift is unlocked or re-submitted. */
export const useSheetLocks = (selectedDate, user, onError) => {
    const [lockStatus, setLockStatus] = useState(null);       // day-level lock
    const [shiftLocks, setShiftLocks] = useState([]);          // per-shift locks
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
                onError('Failed to fetch lock status. Please refresh.');
            }
        }
    };

    useEffect(() => {
        const controller = new AbortController();
        fetchLockStatus(controller.signal);
        return () => controller.abort();
        // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch per date; fetchLockStatus is recreated each render
    }, [selectedDate]);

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

    return { lockStatus, shiftLocks, fetchLockStatus, prevShiftBanner, dismissBanner: () => setPrevShiftBanner(null) };
};
