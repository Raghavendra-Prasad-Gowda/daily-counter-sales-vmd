import { describe, it, expect } from 'vitest';
import { EMPTY_FILTERS, filtersToParams, countActiveFilters } from './ledgerFilters';

describe('ledger filter helpers', () => {
  it('starts with every filter blank', () => {
    expect(Object.values(EMPTY_FILTERS).every((v) => v === '')).toBe(true);
    expect(filtersToParams(EMPTY_FILTERS)).toEqual({});
    expect(countActiveFilters(EMPTY_FILTERS)).toBe(0);
  });

  it('keeps only the filters that are set, trimmed and as strings', () => {
    const params = filtersToParams({ ...EMPTY_FILTERS, type: 'PAYMENT', q: '  wedding ', min_amount: 5, created_by: 3 });
    expect(params).toEqual({ type: 'PAYMENT', q: 'wedding', min_amount: '5', created_by: '3' });
    expect(countActiveFilters({ ...EMPTY_FILTERS, type: 'PAYMENT', q: '  wedding ', min_amount: 5 })).toBe(3);
  });

  it('treats whitespace-only text as not set', () => {
    expect(countActiveFilters({ ...EMPTY_FILTERS, q: '   ' })).toBe(0);
  });
});
