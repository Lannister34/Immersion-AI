import { describe, expect, it } from 'vitest';

import { characterCardIdOf } from './character-card-id.js';

describe('characterCardIdOf', () => {
  it.each([
    ['Лена.json', 'Лена.json'],
    ['Лена.png', 'Лена.json'],
    ['Лена.png.json', 'Лена.png.json'],
    ['Лена.png.png', 'Лена.png.json'],
    ['Лена.JSON', 'Лена.json'],
    ['Лена.PNG', 'Лена.json'],
    ['Лена-png', 'Лена-png'],
    ['png', 'png'],
  ])('names the card of a chat bound to %s, from before or after the move to JSON cards, as %s', (id, cardId) => {
    expect(characterCardIdOf(id)).toBe(cardId);
  });
});
