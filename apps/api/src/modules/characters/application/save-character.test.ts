import { InvalidPromptTemplateError } from '@immersion/domain/prompting';
import { describe, expect, it } from 'vitest';

import type { CharacterCardStore, CharacterFields } from './character-card-store.js';
import { CharacterNotFoundError } from './character-errors.js';
import { updateCharacter } from './save-character.js';

const MALFORMED = '{{#if user}}Привет';
const FIELDS: CharacterFields = {
  description: '',
  exampleDialogue: '',
  firstMessage: '',
  name: 'Ирис',
  personality: '',
  scenario: '',
  systemPrompt: '',
  tags: [],
};
const characterAvatars = { versionOf: () => Promise.resolve(null) };

function cardsHolding(stored: CharacterFields): Pick<CharacterCardStore, 'update'> {
  return {
    update: (id, change) =>
      Promise.resolve().then(() => ({
        ...change(stored),
        createdAt: null,
        id,
        updatedAt: '2026-11-01T10:00:00.000Z',
      })),
  };
}

describe('updateCharacter', () => {
  it('rejects an update of a missing character', async () => {
    const characterCards = { update: () => Promise.resolve(null) };

    await expect(
      updateCharacter('Нет такой.json', FIELDS, { characterAvatars, characterCards }),
    ).rejects.toBeInstanceOf(CharacterNotFoundError);
  });

  it.each([
    'firstMessage',
    'systemPrompt',
  ] as const)('judges a malformed %s by the one stored when the write runs', async (field) => {
    const malformed = { ...FIELDS, [field]: MALFORMED };

    await expect(
      updateCharacter('Ирис.json', malformed, { characterAvatars, characterCards: cardsHolding(malformed) }),
    ).resolves.toMatchObject({ [field]: MALFORMED });
    await expect(
      updateCharacter('Ирис.json', malformed, { characterAvatars, characterCards: cardsHolding(FIELDS) }),
    ).rejects.toBeInstanceOf(InvalidPromptTemplateError);
  });
});
