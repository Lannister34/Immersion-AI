import { describe, expect, it } from 'vitest';

import { CharacterNotFoundError, CharacterUnreadableError } from './character-errors.js';
import { getReadableCharacter } from './get-readable-character.js';

const characterAvatars = { versionOf: () => Promise.resolve(null) };

describe('getReadableCharacter', () => {
  it('counts a damaged card as a missing one, so no chat is started from it', async () => {
    const missing = { read: () => Promise.resolve(null) };
    const damaged = { read: (id: string) => Promise.reject(new CharacterUnreadableError(id)) };

    await expect(
      getReadableCharacter('Ирис.json', { characterAvatars, characterCards: missing }),
    ).rejects.toBeInstanceOf(CharacterNotFoundError);
    await expect(
      getReadableCharacter('Ирис.json', { characterAvatars, characterCards: damaged }),
    ).rejects.toBeInstanceOf(CharacterNotFoundError);
  });
});
