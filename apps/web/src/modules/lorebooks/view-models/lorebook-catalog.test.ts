import type { LorebookSummaryDto } from '@immersion/contracts/lorebooks';
import { describe, expect, it } from 'vitest';

import { LOREBOOK_ORDER, searchLorebooks } from './lorebook-catalog';

const COAST: LorebookSummaryDto = {
  entryCount: 3,
  id: 'coast.json',
  name: 'Побережье 10',
  tags: ['Ёлки', 'море'],
  updatedAt: '2026-10-01T09:00:00.000Z',
};
const CITY: LorebookSummaryDto = {
  entryCount: 12,
  id: 'city.json',
  name: 'Побережье 2',
  tags: [],
  updatedAt: '2026-10-02T09:00:00.000Z',
};

describe('searchLorebooks', () => {
  it.each([
    ['its name', 'побережье 1'],
    ['a tag', 'елки'],
  ])('finds a lorebook by %s', (_case, query) => {
    expect(searchLorebooks([CITY, COAST], query)).toEqual([COAST]);
  });

  it('does not match the file name, which the search does not promise', () => {
    expect(searchLorebooks([CITY, COAST], 'coast')).toEqual([]);
  });
});

describe('LOREBOOK_ORDER', () => {
  it('orders by name with numbers by value', () => {
    expect([COAST, CITY].sort(LOREBOOK_ORDER.name)).toEqual([CITY, COAST]);
  });

  it('orders by the number of entries, largest first', () => {
    expect([COAST, CITY].sort(LOREBOOK_ORDER.entries)).toEqual([CITY, COAST]);
  });

  it('orders by the last change, newest first', () => {
    expect([COAST, CITY].sort(LOREBOOK_ORDER.updated)).toEqual([CITY, COAST]);
  });
});
