import { describe, expect, it } from 'vitest';

import type { CharacterRecord } from './character-card-store.js';
import { toCharacterDetailDto, toCharacterSummaryDto } from './character-dto.js';

const RECORD: CharacterRecord = {
  createdAt: null,
  description: 'Ведьма с болот.',
  exampleDialogue: '',
  firstMessage: 'Привет.',
  id: 'Ирис & Ко?.json',
  name: 'Ирис',
  personality: '',
  scenario: '',
  systemPrompt: '',
  tags: ['маг'],
  updatedAt: '2026-11-01T10:00:00.000Z',
};
const ENCODED_ID = '%D0%98%D1%80%D0%B8%D1%81%20%26%20%D0%9A%D0%BE%3F.json';

describe('character DTOs', () => {
  it('the detail carries every field of the card and its avatar URL', () => {
    expect(toCharacterDetailDto(RECORD, 7)).toEqual({
      ...RECORD,
      avatarUrl: `/api/characters/${ENCODED_ID}/avatar?v=7`,
    });
  });

  it('an avatar whose version is zero has a URL, and a card without an avatar has none', () => {
    expect(toCharacterDetailDto(RECORD, 0).avatarUrl).toBe(`/api/characters/${ENCODED_ID}/avatar?v=0`);
    expect(toCharacterDetailDto(RECORD, null).avatarUrl).toBeNull();
  });

  it('the summary carries the chat usage and none of the card text', () => {
    expect(toCharacterSummaryDto(RECORD, null, { chatCount: 2, lastChatAt: '2026-11-02T10:00:00.000Z' })).toEqual({
      avatarUrl: null,
      chatCount: 2,
      id: RECORD.id,
      lastChatAt: '2026-11-02T10:00:00.000Z',
      name: 'Ирис',
      updatedAt: '2026-11-01T10:00:00.000Z',
    });
  });
});
