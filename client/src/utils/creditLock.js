import api from '../api/axios';

/**
 * Whether customer credit is closed to a salesperson for a date: their shift's credit lock, or the whole day locked
 * (by an admin or the auto-lock). Informational — the server still refuses a locked save — so one failing lookup
 * must not hide the other.
 */
export const readCreditLock = (date, shiftId) => {
    const read = (url) => api.get(url).then((res) => res?.data).catch(() => null);
    return Promise.all([read(`/api/inventory/lock/shift-lock/${date}`), read(`/api/inventory/lock/${date}`)])
        .then(([shiftLocks, dayLock]) => {
            const mine = Array.isArray(shiftLocks) ? shiftLocks.find(sl => sl.shift_id === shiftId) : null;
            return Boolean(mine?.credit_locked) || Boolean(dayLock?.is_locked);
        });
};
