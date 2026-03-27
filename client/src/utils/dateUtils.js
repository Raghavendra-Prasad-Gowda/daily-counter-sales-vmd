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
