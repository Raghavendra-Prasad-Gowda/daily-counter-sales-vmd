import { describe, it, expect } from 'vitest';
import { MIN_PASSWORD_LENGTH, PAYMENT_MODES, formatRupees } from './constants';

describe('constants', () => {
  it('mirrors the server password minimum', () => {
    expect(MIN_PASSWORD_LENGTH).toBe(8);
  });

  it('offers exactly the payment modes the server accepts', () => {
    expect(PAYMENT_MODES.map((m) => m.value)).toEqual(['CASH', 'UPI', 'BANK']);
    PAYMENT_MODES.forEach((m) => expect(m.label).toBeTruthy());
  });
});

describe('formatRupees', () => {
  it('uses Indian digit grouping with two decimals', () => {
    expect(formatRupees(1234567.5)).toBe('₹12,34,567.50');
    expect(formatRupees(0.5)).toBe('₹0.50');
  });

  it('treats missing values as zero', () => {
    expect(formatRupees(undefined)).toBe('₹0.00');
    expect(formatRupees(null)).toBe('₹0.00');
    expect(formatRupees(0)).toBe('₹0.00');
  });

  it('formats negatives', () => {
    expect(formatRupees(-250)).toMatch(/-₹250\.00/);
  });
});
