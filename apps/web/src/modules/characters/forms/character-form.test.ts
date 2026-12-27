import type { CharacterDetailDto } from '@immersion/contracts/characters';
import { describe, expect, it } from 'vitest';

import { describeZodIssue } from '../../../shared/forms/zod-issue-message';
import { type CharacterFormValues, characterFormSchema } from './character-form';
import { toCharacterFormValues } from './character-form-values';

const DETAIL: CharacterDetailDto = {
  avatarUrl: '/api/characters/shkiper.json/avatar?v=1',
  createdAt: null,
  description: '  Угрюмый моряк.\n',
  exampleDialogue: '<START>\n{{char}}: Хм.',
  firstMessage: 'Эй, на палубе!{{/if}}',
  id: 'shkiper.json',
  name: 'Шкипер',
  personality: 'Молчалив 🐋',
  scenario: 'Шхуна у причала.',
  systemPrompt: 'Пиши скупо.',
  tags: ['море', 'нуар'],
  updatedAt: '2026-11-13T09:00:00.000Z',
};

function fieldErrors(changes: Partial<CharacterFormValues>): [string, string][] {
  const parsed = characterFormSchema.safeParse({ ...toCharacterFormValues(DETAIL), ...changes }, { reportInput: true });
  return (parsed.error?.issues ?? []).map((issue) => [String(issue.path[0]), describeZodIssue(issue)]);
}

describe('character form', () => {
  it('a card round-trips through form values', () => {
    const { avatarUrl: _avatarUrl, createdAt: _createdAt, id: _id, updatedAt: _updatedAt, ...saved } = DETAIL;

    expect(characterFormSchema.parse(toCharacterFormValues(DETAIL))).toEqual(saved);
  });

  it('a new card starts with every field empty', () => {
    expect(Object.values(toCharacterFormValues(null)).join('')).toBe('');
    expect(Object.keys(toCharacterFormValues(null)).sort()).toEqual(Object.keys(toCharacterFormValues(DETAIL)).sort());
  });

  it('spaces around the name and the commas of the tags give the command of the saved card', () => {
    const saved = toCharacterFormValues(DETAIL);

    expect(characterFormSchema.parse({ ...saved, name: ' Шкипер ', tagsText: 'море ,нуар,, ' })).toEqual(
      characterFormSchema.parse(saved),
    );
  });

  it('a 5001-character personality is a personality field error', () => {
    expect(fieldErrors({ personality: 'ж'.repeat(5_001) })).toEqual([['personality', 'Не длиннее 5000 символов']]);
  });

  it('an empty name is a required-field error', () => {
    expect(fieldErrors({ name: ' ' })).toEqual([['name', 'Заполните поле']]);
  });

  it('a tag of 61 characters and a 51st tag are errors of the tags field', () => {
    expect(fieldErrors({ tagsText: `море, ${'ё'.repeat(61)}` })).toEqual([['tagsText', 'Не длиннее 60 символов']]);
    expect(fieldErrors({ tagsText: Array.from({ length: 51 }, (_, index) => `тег${index}`).join(',') })).toEqual([
      ['tagsText', 'Не больше 50 элементов'],
    ]);
  });
});
