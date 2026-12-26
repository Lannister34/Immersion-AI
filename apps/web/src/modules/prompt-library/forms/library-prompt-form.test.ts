import type { LibraryPromptDetailDto } from '@immersion/contracts/prompt-library';
import { describe, expect, it } from 'vitest';

import { describeZodIssue } from '../../../shared/forms/zod-issue-message';
import { type LibraryPromptFormValues, libraryPromptFormSchema } from './library-prompt-form';
import { showsLibraryPrompt, toLibraryPromptFormValues } from './library-prompt-form-values';

const DETAIL: LibraryPromptDetailDto = {
  builtIn: false,
  createdAt: null,
  id: 'Ведущий.json',
  keepWorldNotes: true,
  name: 'Ведущий',
  revision: '1111111111111111',
  text: '  Веди {{#if user}}игру.\n',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

function fieldErrors(changes: Partial<LibraryPromptFormValues>): [string, string][] {
  const values = { ...toLibraryPromptFormValues(DETAIL), ...changes };
  const parsed = libraryPromptFormSchema.safeParse(values, { reportInput: true });
  return (parsed.error?.issues ?? []).map((issue) => [String(issue.path[0]), describeZodIssue(issue)]);
}

describe('library prompt form', () => {
  it('a prompt round-trips through form values, a malformed template included', () => {
    expect(libraryPromptFormSchema.parse(toLibraryPromptFormValues(DETAIL))).toEqual({
      keepWorldNotes: true,
      name: 'Ведущий',
      text: DETAIL.text,
    });
  });

  it('a blank text and a blank name ask in Russian to fill the field', () => {
    expect(fieldErrors({ name: ' ', text: ' \n' })).toEqual([
      ['name', 'Заполните поле'],
      ['text', 'Заполните поле'],
    ]);
  });

  it('a text over the limit is an error of the text field', () => {
    expect(fieldErrors({ text: 'ж'.repeat(20_001) })).toEqual([['text', 'Не длиннее 20000 символов']]);
  });

  it('values show the prompt they were read from until the text, the name or the notes differ', () => {
    const values = toLibraryPromptFormValues(DETAIL);

    expect(showsLibraryPrompt({ ...values, name: ' Ведущий ' }, DETAIL)).toBe(true);
    expect(showsLibraryPrompt({ ...values, name: 'Рассказчик' }, DETAIL)).toBe(false);
    expect(showsLibraryPrompt({ ...values, text: DETAIL.text.trim() }, DETAIL)).toBe(false);
    expect(showsLibraryPrompt({ ...values, keepWorldNotes: false }, DETAIL)).toBe(false);
  });
});
