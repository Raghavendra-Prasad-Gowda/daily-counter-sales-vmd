import { describe, it, expect, vi, afterEach } from 'vitest';
import { getIndiaDate, getYesterday, formatDateDisplay, formatShortDate } from './dateUtils';

afterEach(() => vi.useRealTimers());

describe('getIndiaDate', () => {
    it('returns the India calendar day, not the UTC day', () => {
        vi.useFakeTimers();
        // 20:00 UTC on 3 Apr = 01:30 IST on 4 Apr
        vi.setSystemTime(new Date('2026-04-03T20:00:00Z'));
        expect(getIndiaDate()).toBe('2026-04-04');
    });

    it('stays on the same day before India midnight', () => {
        vi.useFakeTimers();
        // 18:00 UTC = 23:30 IST, still the 3rd
        vi.setSystemTime(new Date('2026-04-03T18:00:00Z'));
        expect(getIndiaDate()).toBe('2026-04-03');
    });

    it('is zero-padded YYYY-MM-DD', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-01-05T06:00:00Z'));
        expect(getIndiaDate()).toBe('2026-01-05');
    });
});

describe('getYesterday', () => {
    it('is one day before the India date', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-04-03T06:00:00Z'));
        expect(getYesterday()).toBe('2026-04-02');
    });

    it('crosses month and year boundaries', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-03-01T06:00:00Z'));
        expect(getYesterday()).toBe('2026-02-28');
        vi.setSystemTime(new Date('2026-01-01T06:00:00Z'));
        expect(getYesterday()).toBe('2025-12-31');
    });

    it('handles leap days', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2028-03-01T06:00:00Z'));
        expect(getYesterday()).toBe('2028-02-29');
    });

    it('follows the India date when UTC is still on the previous day', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-04-03T20:00:00Z')); // IST: 4 Apr
        expect(getYesterday()).toBe('2026-04-03');
    });
});

describe('formatDateDisplay', () => {
    it('formats a date string in long US form', () => {
        expect(formatDateDisplay('2026-04-03')).toBe('Friday, April 3, 2026');
    });

    it('merges option overrides', () => {
        expect(formatDateDisplay('2026-04-03', { weekday: undefined })).toBe('April 3, 2026');
        expect(formatDateDisplay('2026-04-03', { month: 'short', weekday: 'short' })).toBe('Fri, Apr 3, 2026');
    });

    it('returns N/A for empty values', () => {
        expect(formatDateDisplay('')).toBe('N/A');
        expect(formatDateDisplay(null)).toBe('N/A');
        expect(formatDateDisplay(undefined)).toBe('N/A');
    });
});

describe('formatShortDate', () => {
    it('formats YYYY-MM-DD as dd Mon yyyy without timezone drift', () => {
        expect(formatShortDate('2026-10-05')).toBe('05 Oct 2026');
        expect(formatShortDate('2026-01-31')).toBe('31 Jan 2026');
    });

    it('accepts full ISO timestamps by using only the date part', () => {
        expect(formatShortDate('2026-10-05T23:59:59.000Z')).toBe('05 Oct 2026');
    });

    it('returns N/A for empty values', () => {
        expect(formatShortDate('')).toBe('N/A');
        expect(formatShortDate(undefined)).toBe('N/A');
    });
});
