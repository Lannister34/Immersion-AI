import { describe, expect, it } from 'vitest';

import type { CharacterRecord } from './character-card-store.js';
import { characterAvatarUrl, toCharacterDetailDto, toCharacterSummaryDto } from './character-dto.js';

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

describe('characterAvatarUrl', () => {
  it('carries the avatar version and an id escaped for the path', () => {
    expect(characterAvatarUrl(RECORD.id, 1_793_527_200_123)).toBe(
      `/api/characters/${ENCODED_ID}/avatar?v=1793527200123`,
    );
  });

  it('gives a URL to an avatar whose version is zero', () => {
    expect(characterAvatarUrl('Ember.json', 0)).toBe('/api/characters/Ember.json/avatar?v=0');
  });

  it('gives no URL to a card without an avatar', () => {
    expect(characterAvatarUrl(RECORD.id, null)).toBeNull();
  });
});

describe('character DTOs', () => {
  it('the detail carries every field of the card and its avatar URL', () => {
    expect(toCharacterDetailDto(RECORD, 7)).toEqual({
      ...RECORD,
      avatarUrl: `/api/characters/${ENCODED_ID}/avatar?v=7`,
    });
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
