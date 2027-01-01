/**
 * Centralized date utility to ensure consistent date handling across the app.
 * Anchored to India Time (Asia/Kolkata).
 */

/**
 * Returns the current date in India timezone as a YYYY-MM-DD string.
 * This ensures "Today" is consistent regardless of the user's local browser timezone.
 */
export const getIndiaDate = () => {
    const now = new Date();
    return now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
};

/**
 * Returns the first day of the current India month as a YYYY-MM-DD string (e.g. "2026-12-01").
 */
export const getMonthStart = () => `${getIndiaDate().slice(0, 7)}-01`;

/**
 * Returns yesterday's date in India timezone as a YYYY-MM-DD string.
 */
export const getYesterday = () => {
    const today = getIndiaDate();
    const d = new Date(today + 'T12:00:00');
    d.setDate(d.getDate() - 1);
    return d.toLocaleDateString('en-CA');
};

/**
 * Formats a date string for display in the UI.
 */
export const formatDateDisplay = (dateString, options = {}) => {
    if (!dateString) return 'N/A';
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        ...options
    });
};

/**
 * Formats a YYYY-MM-DD string as "05 Oct 2026" without any timezone shift.
 */
export const formatShortDate = (dateString) => {
    if (!dateString) return 'N/A';
    const [y, m, d] = dateString.slice(0, 10).split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', {
        day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC'
    });
};

/**
 * Returns the minutes since midnight in India right now (e.g. 05:00 → 300).
 */
export const getIndiaMinutesOfDay = () => {
    const [h, m] = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata' }).split(':').map(Number);
    return h * 60 + m;
};
