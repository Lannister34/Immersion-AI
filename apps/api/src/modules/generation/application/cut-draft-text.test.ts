import { describe, expect, it } from 'vitest';

import { cutDraftText } from './cut-draft-text.js';

describe('cutDraftText', () => {
  it('returns a text at the limit unchanged and cuts a longer one exactly at the limit', () => {
    expect(cutDraftText('абвг', 4)).toBe('абвг');
    expect(cutDraftText('абвгд', 4)).toBe('абвг');
  });

  it.each([1, 7])('drops the whole {{user}} when %i of its characters would fit', (fitting) => {
    expect(cutDraftText('Привет, {{user}}!', 'Привет, '.length + fitting)).toBe('Привет, ');
  });

  it('keeps a {{user}} that ends exactly at the limit', () => {
    expect(cutDraftText('Привет, {{user}}!', 'Привет, {{user}}'.length)).toBe('Привет, {{user}}');
  });

  it('drops an emoji whose surrogate pair the limit would split', () => {
    expect(cutDraftText('аб🌸🌸', 3)).toBe('аб');
    expect(cutDraftText('аб🌸🌸', 4)).toBe('аб🌸');
  });

  it('cuts at the limit inside braces that hold no placeholder', () => {
    const braced = `{{${'я'.repeat(200)}}}`;

    expect(cutDraftText(braced, 100)).toBe(braced.slice(0, 100));
  });
});
