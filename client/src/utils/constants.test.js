import { describe, it, expect } from 'vitest';
import { MIN_PASSWORD_LENGTH, PAYMENT_MODES, formatRupees } from './constants';

describe('constants', () => {
    it('mirrors the server password policy', () => {
        expect(MIN_PASSWORD_LENGTH).toBe(8);
    });

    it('exposes the three payment modes the API accepts', () => {
        expect(PAYMENT_MODES.map((m) => m.value)).toEqual(['CASH', 'UPI', 'BANK']);
        expect(PAYMENT_MODES.every((m) => m.label)).toBe(true);
    });
});

describe('formatRupees', () => {
    it('formats with the rupee symbol, Indian grouping and 2 decimals', () => {
        expect(formatRupees(247181.5)).toBe('₹2,47,181.50');
        expect(formatRupees(0)).toBe('₹0.00');
        expect(formatRupees(1234567)).toBe('₹12,34,567.00');
    });

    it('treats empty/invalid values as zero', () => {
        expect(formatRupees(undefined)).toBe('₹0.00');
        expect(formatRupees(null)).toBe('₹0.00');
        expect(formatRupees(NaN)).toBe('₹0.00');
    });

    it('handles negatives', () => {
        expect(formatRupees(-50)).toMatch(/-₹50\.00/);
    });
});
