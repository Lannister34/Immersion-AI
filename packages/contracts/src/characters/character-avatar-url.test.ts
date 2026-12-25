import { describe, expect, it } from 'vitest';

import { characterAvatarUrl } from './character-avatar-url.js';

const ENCODED_ID = '%D0%98%D1%80%D0%B8%D1%81%20%26%20%D0%9A%D0%BE%3F.json';

describe('characterAvatarUrl', () => {
  it('carries the avatar version and an id escaped for the path', () => {
    expect(characterAvatarUrl('Ирис & Ко?.json', 1_793_527_200_123)).toBe(
      `/api/characters/${ENCODED_ID}/avatar?v=1793527200123`,
    );
  });

  it('carries a version of zero', () => {
    expect(characterAvatarUrl('Ember.json', 0)).toBe('/api/characters/Ember.json/avatar?v=0');
  });

  it('has no query when no version is given', () => {
    expect(characterAvatarUrl('Ирис & Ко?.json')).toBe(`/api/characters/${ENCODED_ID}/avatar`);
  });
});
