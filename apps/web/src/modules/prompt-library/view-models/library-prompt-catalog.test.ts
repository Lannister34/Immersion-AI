import type { LibraryPromptSummaryDto } from '@immersion/contracts/prompt-library';
import { describe, expect, it } from 'vitest';

import { searchLibraryPrompts } from './library-prompt-catalog';

function prompt(id: string, name: string, preview: string): LibraryPromptSummaryDto {
  return { builtIn: false, id, keepWorldNotes: false, name, preview, revision: '2222222222222222', updatedAt: null };
}

const NOIR = prompt('noir.json', 'Нуар', 'Ты ведёшь мрачный детектив.');
const MASTER = prompt('master.json', 'Гейм-мастер', 'Ты ведущий игры.');

describe('searchLibraryPrompts', () => {
  it.each([
    ['its name', 'нуар'],
    ['the start of its text', 'ведешь'],
  ])('finds a prompt by %s', (_case, query) => {
    expect(searchLibraryPrompts([MASTER, NOIR], query)).toEqual([NOIR]);
  });

  it('does not match the file name, which the search does not promise', () => {
    expect(searchLibraryPrompts([MASTER, NOIR], 'noir')).toEqual([]);
  });
});
