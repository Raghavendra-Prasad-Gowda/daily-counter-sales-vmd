import { describe, it, expect, vi } from 'vitest';
import { fetchAllPages } from './fetchAllPages';

const pageOf = (items, totalPages) => ({ data: { items, pagination: { totalPages }, balance: 5 } });

describe('fetchAllPages', () => {
  it('reads every page in order and keeps the first response for totals', async () => {
    const fetchPage = vi.fn((p) => Promise.resolve(pageOf([`a${p}`, `b${p}`], 3)));
    const { first, rows } = await fetchAllPages(fetchPage, (d) => d.items);
    expect(fetchPage.mock.calls.map(([p]) => p)).toEqual([1, 2, 3]);
    expect(rows).toEqual(['a1', 'b1', 'a2', 'b2', 'a3', 'b3']);
    expect(first.balance).toBe(5);
  });

  it('makes one request when there is no pagination block or only one page', async () => {
    const fetchPage = vi.fn(() => Promise.resolve({ data: { items: [1, 2] } }));
    expect((await fetchAllPages(fetchPage, (d) => d.items)).rows).toEqual([1, 2]);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it('treats a missing rows field as empty and rejects when any page fails', async () => {
    expect((await fetchAllPages(() => Promise.resolve({ data: {} }), (d) => d.items)).rows).toEqual([]);
    const failing = vi.fn((p) => (p === 2 ? Promise.reject(new Error('boom')) : Promise.resolve(pageOf([1], 2))));
    await expect(fetchAllPages(failing, (d) => d.items)).rejects.toThrow('boom');
  });
});
