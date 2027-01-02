import { describe, it, expect } from 'vitest';
import { paginateGroups } from './paginateGroups';

const group = (name, size) => [name, Array.from({ length: size }, (_, i) => `${name}${i}`)];
const groups = [group('a', 8), group('b', 4), group('c', 5), group('d', 12)];

describe('paginateGroups', () => {
  it('keeps each group whole', () => {
    expect(paginateGroups(groups, 1, 10)).toMatchObject({ totalPages: 3, from: 0, to: 8 });
    expect(paginateGroups(groups, 2, 10)).toMatchObject({ from: 8, to: 17, shown: [groups[1], groups[2]] });
  });

  it('gives an oversized group its own page', () => {
    expect(paginateGroups(groups, 3, 10)).toMatchObject({ from: 17, to: 29, shown: [groups[3]] });
  });

  it('has one empty page when there is nothing', () => {
    expect(paginateGroups([], 1, 10)).toEqual({ shown: [], totalPages: 1, from: 0, to: 0 });
  });
});
