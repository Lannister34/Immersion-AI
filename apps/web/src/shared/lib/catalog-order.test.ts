import { describe, expect, it } from 'vitest';

import { compareLatestFirst, compareNames } from './catalog-order';

describe('compareNames', () => {
  it('sorts Глава 2 before Глава 10', () => {
    expect(['Глава 10', 'Глава 2', 'Глава 1'].sort(compareNames)).toEqual(['Глава 1', 'Глава 2', 'Глава 10']);
  });

  it('sorts ё among the names in е, whatever the case', () => {
    expect(['Жук', 'Ель', 'ёлка', 'Дом', 'ежи'].sort(compareNames)).toEqual(['Дом', 'ежи', 'ёлка', 'Ель', 'Жук']);
  });

  it('orders names that differ only in ё or in case the same way from any starting order', () => {
    const names = ['все', 'Всё', 'всё', 'Все'];

    expect([...names].sort(compareNames)).toEqual([...names].reverse().sort(compareNames));
  });
});

describe('compareLatestFirst', () => {
  it('puts the item updated last first', () => {
    const older = { updatedAt: '2026-09-30T23:59:59.000Z' };
    const newer = { updatedAt: '2026-10-01T00:00:00.000Z' };

    expect([older, newer].sort(compareLatestFirst)).toEqual([newer, older]);
  });
});
