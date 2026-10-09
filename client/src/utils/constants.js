/**
 * Client-side constants that mirror server-side values in server/utils/constants.js.
 * Keep these in sync when the server values change.
 */

// Minimum password length enforced by the server on registration, reset, and change flows.
export const MIN_PASSWORD_LENGTH = 8;

export const PAYMENT_MODES = [
    { value: 'CASH', label: 'Cash' },
    { value: 'UPI', label: 'UPI' },
    { value: 'BANK', label: 'Bank' },
];

export const formatRupees = (amount) =>
    new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2 }).format(amount || 0);
