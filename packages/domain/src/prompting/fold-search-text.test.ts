import { describe, expect, it } from 'vitest';

import { foldSearchText } from './fold-search-text.js';

describe('foldSearchText', () => {
  it('folds the case and ё to е', () => {
    expect(foldSearchText('Ёжик и ёлка')).toBe('ежик и елка');
  });

  it('folds a letter written with a combining mark like the same letter written as one character', () => {
    expect(foldSearchText('Е\u0308лка')).toBe('елка');
    expect(foldSearchText('Зеленыи\u0306')).toBe('зеленый');
  });

  it('keeps й apart from и and other accented letters apart from the plain ones', () => {
    expect(foldSearchText('Йод')).toBe('йод');
    expect(foldSearchText('Café')).toBe('café');
  });

  it('keeps line breaks, emoji and spaces', () => {
    expect(foldSearchText(' Маяк\n🐉 ')).toBe(' маяк\n🐉 ');
  });
});
