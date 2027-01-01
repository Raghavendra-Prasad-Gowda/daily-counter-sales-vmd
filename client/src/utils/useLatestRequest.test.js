/**
 * useLatestRequest — only the newest request counts as current.
 */
import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useLatestRequest } from './useLatestRequest';

describe('useLatestRequest', () => {
  it('marks an earlier request stale once a newer one starts, across re-renders', () => {
    const { result, rerender } = renderHook(() => useLatestRequest());
    const first = result.current();
    expect(first()).toBe(true);
    rerender();
    const second = result.current();
    expect(first()).toBe(false);
    expect(second()).toBe(true);
  });
});
