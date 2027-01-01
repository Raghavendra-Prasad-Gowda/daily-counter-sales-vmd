import { describe, it, expect } from 'vitest';
import { formatQty, formatAmount, formatShiftTime, formatFinalizedAt } from './sheetFormat';

describe('sheetFormat', () => {
  it.each([[12, '12.00'], ['3.456', '3.46'], [0, '0.00'], [null, '—'], [undefined, '—'], ['x', '—']])(
    'formatQty(%s) → %s', (value, expected) => expect(formatQty(value)).toBe(expected));

  it.each([['1234.5', '₹1,234.50'], [100000, '₹1,00,000.00'], [null, '₹0.00'], ['x', '₹0.00']])(
    'formatAmount(%s) → %s', (value, expected) => expect(formatAmount(value)).toBe(expected));

  it.each([['00:00', '12AM'], ['05:00', '5AM'], ['12:00', '12PM'], ['15:30', '3PM'], ['', ''], [null, '']])(
    'formatShiftTime(%s) → %s', (value, expected) => expect(formatShiftTime(value)).toBe(expected));

  it('formats a finalized timestamp, with the year only when asked', () => {
    const ts = '2026-04-03T10:15:00';
    expect(formatFinalizedAt(ts)).toMatch(/03 Apr/);
    expect(formatFinalizedAt(ts)).not.toMatch(/2026/);
    expect(formatFinalizedAt(ts, { withYear: true })).toMatch(/2026/);
  });

  it('returns null without a usable timestamp', () => {
    expect(formatFinalizedAt(null)).toBeNull();
    expect(formatFinalizedAt('not a date')).toBeNull();
  });
});
