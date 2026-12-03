import { describe, expect, it } from 'vitest';

import { libraryPromptCopyName } from './copy-name';

const DRAGON = '\u{1F409}';

describe('libraryPromptCopyName', () => {
  it('fits the copy of a name at its length limit into the limit without splitting a character', () => {
    const longest = DRAGON.repeat(100);
    const copy = libraryPromptCopyName(longest);

    expect(copy).toBe(`${DRAGON.repeat(96)} (копия)`);
    expect(copy.length).toBeLessThanOrEqual(200);
    expect(libraryPromptCopyName('Я'.repeat(200))).toBe(`${'Я'.repeat(192)} (копия)`);
    expect(libraryPromptCopyName('Ведущий')).toBe('Ведущий (копия)');
  });
});
