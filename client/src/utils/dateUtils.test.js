/**
 * dateUtils tests — India-timezone date helpers.
 * Time is frozen with fake timers so the assertions are exact.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { getIndiaDate, getMonthStart, getYesterday, formatDateDisplay, formatShortDate, getIndiaMinutesOfDay } from './dateUtils';

afterEach(() => vi.useRealTimers());

describe('getMonthStart', () => {
  it('is the 1st of the current India month', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-21T06:00:00Z'));
    expect(getMonthStart()).toBe('2026-12-01');
  });

  it('follows India, not UTC, across a month boundary', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-31T20:00:00Z')); // 01:30 IST on 1 November
    expect(getMonthStart()).toBe('2026-11-01');
  });
});

describe('getIndiaDate', () => {
  it('uses the India calendar day even when UTC is still on the previous day', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-02T20:00:00Z')); // 01:30 IST on the 3rd
    expect(getIndiaDate()).toBe('2026-04-03');
  });

  it('does not roll forward when India is still on the same UTC day', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-03T05:00:00Z')); // 10:30 IST
    expect(getIndiaDate()).toBe('2026-04-03');
  });

  it('is zero-padded YYYY-MM-DD', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-05T06:00:00Z'));
    expect(getIndiaDate()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(getIndiaDate()).toBe('2026-01-05');
  });
});

describe('getYesterday', () => {
  it('is one day before the India date', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-03T05:00:00Z'));
    expect(getYesterday()).toBe('2026-04-02');
  });

  it('crosses month and year boundaries', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-01T05:00:00Z'));
    expect(getYesterday()).toBe('2026-02-28');
    vi.setSystemTime(new Date('2026-01-01T05:00:00Z'));
    expect(getYesterday()).toBe('2025-12-31');
  });

  it('handles a leap day', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2028-03-01T05:00:00Z'));
    expect(getYesterday()).toBe('2028-02-29');
  });
});

describe('formatDateDisplay', () => {
  it('formats a date as a long US string', () => {
    expect(formatDateDisplay('2026-04-03T12:00:00')).toBe('Friday, April 3, 2026');
  });

  it('merges caller options over the defaults', () => {
    expect(formatDateDisplay('2026-04-03T12:00:00', { weekday: undefined, month: 'short' })).toBe('Apr 3, 2026');
  });

  it('returns N/A for empty values', () => {
    expect(formatDateDisplay('')).toBe('N/A');
    expect(formatDateDisplay(null)).toBe('N/A');
    expect(formatDateDisplay(undefined)).toBe('N/A');
  });
});

describe('formatShortDate', () => {
  it('formats YYYY-MM-DD without a timezone shift', () => {
    expect(formatShortDate('2026-10-05')).toBe('05 Oct 2026');
    expect(formatShortDate('2026-01-01')).toBe('01 Jan 2026');
  });

  it('ignores a time suffix', () => {
    expect(formatShortDate('2026-10-05T23:59:59.000Z')).toBe('05 Oct 2026');
  });

  it('returns N/A for empty values', () => {
    expect(formatShortDate('')).toBe('N/A');
    expect(formatShortDate(undefined)).toBe('N/A');
  });
});

describe('getIndiaMinutesOfDay', () => {
  afterEach(() => vi.useRealTimers());

  it.each([
    ['2026-04-02T18:30:00Z', 0],      // midnight in India
    ['2026-04-02T23:30:00Z', 300],    // 05:00
    ['2026-04-03T18:29:00Z', 1439],   // 23:59
  ])('at %s is %i minutes', (instant, minutes) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(instant));
    expect(getIndiaMinutesOfDay()).toBe(minutes);
  });
});
