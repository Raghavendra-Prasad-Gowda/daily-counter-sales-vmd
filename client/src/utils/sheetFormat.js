/** Number, money and time formatting shared by the stock sheets and sales reports. */
import { formatRupees } from './constants';

/** A quantity to two decimals, or — when there is no number. */
export const formatQty = (value) => {
    const n = parseFloat(value);
    return Number.isNaN(n) ? '—' : n.toFixed(2);
};

/** Rupees from a number or numeric string; anything else shows as ₹0.00. */
export const formatAmount = (value) => formatRupees(parseFloat(value) || 0);

/** "05:00" → "5AM", "15:00" → "3PM". */
export const formatShiftTime = (loginTime) => {
    if (!loginTime) return '';
    const [h] = loginTime.split(':').map(Number);
    if (h === 0) return '12AM';
    if (h < 12) return `${h}AM`;
    if (h === 12) return '12PM';
    return `${h - 12}PM`;
};

/** When a shift was finalized, e.g. "03 Apr, 10:15 am"; null when there is no usable timestamp. */
export const formatFinalizedAt = (timestamp, { withYear = false } = {}) => {
    if (!timestamp) return null;
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) return null;
    return date.toLocaleString('en-IN', {
        day: '2-digit', month: 'short', ...(withYear && { year: 'numeric' }),
        hour: '2-digit', minute: '2-digit', hour12: true
    });
};
