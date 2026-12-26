import { describe, expect, it } from 'vitest';

import type { CharacterCardStore, CharacterRecord } from './character-card-store.js';
import { CharacterUnreadableError } from './character-errors.js';
import { findCharacter } from './find-character.js';

const RECORD: CharacterRecord = {
  createdAt: null,
  description: 'Ведьма с болот.',
  exampleDialogue: '',
  firstMessage: '',
  id: 'Ирис.json',
  name: 'Ирис',
  personality: '',
  scenario: '',
  systemPrompt: '',
  tags: [],
  updatedAt: '2026-11-01T10:00:00.000Z',
};
const characterAvatars = { versionOf: (id: string) => Promise.resolve(id === RECORD.id ? 7 : null) };

function dependenciesReading(read: CharacterCardStore['read']) {
  return { characterAvatars, characterCards: { read } };
}

describe('findCharacter', () => {
  it('gives the card an image id stands for, with the avatar of that card', async () => {
    const dependencies = dependenciesReading(() => Promise.resolve(RECORD));

    await expect(findCharacter('Ирис.png', dependencies)).resolves.toEqual({
      ...RECORD,
      avatarUrl: `/api/characters/${encodeURIComponent('Ирис.json')}/avatar?v=7`,
    });
  });

  it('finds nothing under a missing or a damaged card, so a chat bound to it still gets a prompt', async () => {
    const missing = dependenciesReading(() => Promise.resolve(null));
    const damaged = dependenciesReading((id) => Promise.reject(new CharacterUnreadableError(id)));

    await expect(findCharacter('Ирис.json', missing)).resolves.toBeNull();
    await expect(findCharacter('Ирис.json', damaged)).resolves.toBeNull();
  });

  it('passes on a read failure instead of hiding it as a missing card', async () => {
    const failure = Object.assign(new Error('EBUSY'), { code: 'EBUSY' });

    await expect(
      findCharacter(
        'Ирис.json',
        dependenciesReading(() => Promise.reject(failure)),
      ),
    ).rejects.toBe(failure);
  });
});
