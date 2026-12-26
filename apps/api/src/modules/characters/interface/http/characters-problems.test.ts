import { describe, expect, it } from 'vitest';

import { CharacterNotFoundError, CharacterUnreadableError } from '../../application/character-errors.js';
import { InvalidCharacterCardError } from '../../domain/png-character-card.js';
import { charactersProblems } from './characters-problems.js';

describe('charactersProblems', () => {
  it('answers a missing character with 404 character_not_found in Russian, without echoing the id', () => {
    expect(charactersProblems.map(new CharacterNotFoundError('Эльвира'))).toEqual({
      statusCode: 404,
      body: { code: 'character_not_found', message: 'Персонаж не найден.' },
    });
  });

  it('answers a damaged card file with 500 character_unreadable in Russian, without echoing the id', () => {
    expect(charactersProblems.map(new CharacterUnreadableError('Эльвира'))).toEqual({
      statusCode: 500,
      body: {
        code: 'character_unreadable',
        message: 'Файл персонажа повреждён, поэтому он не читается и не перезаписывается.',
      },
    });
  });

  it('answers an invalid character card with 400 invalid_character_card and the reason the import was refused', () => {
    const refusal = 'В PNG нет карточки персонажа SillyTavern: не найден блок chara или ccv3.';

    expect(charactersProblems.map(new InvalidCharacterCardError(refusal))).toEqual({
      statusCode: 400,
      body: { code: 'invalid_character_card', message: refusal },
    });
  });
});
