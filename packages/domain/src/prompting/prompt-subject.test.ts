import { describe, expect, it } from 'vitest';

import { type PromptCard, type PromptLibraryScenario, resolvePromptSubject } from './prompt-subject.js';

const CARD: PromptCard = {
  character: {
    description: 'Смотрительница маяка.',
    mesExample: null,
    name: 'Лиара',
    personality: null,
    systemPrompt: null,
  },
  scenario: 'Шторм у маяка.',
};

const PICNIC: PromptLibraryScenario = { concept: 'Летний день.', content: 'Пикник у реки.', name: 'Пикник' };

describe('resolvePromptSubject', () => {
  it('a card is played as a character, in its own scenario or in the linked one', () => {
    expect(resolvePromptSubject({ card: CARD, scenario: null, storedCharacterName: 'Старое имя' })).toEqual({
      character: CARD.character,
      mode: 'character',
      scene: 'Шторм у маяка.',
    });
    expect(resolvePromptSubject({ card: CARD, scenario: PICNIC, storedCharacterName: 'Лиара' })).toMatchObject({
      mode: 'character',
      scene: 'Пикник у реки.',
    });
  });

  it('a linked scenario without text leaves the scenario of the card in place', () => {
    const empty = { concept: null, content: null, name: 'Пустота' };

    expect(resolvePromptSubject({ card: CARD, scenario: empty, storedCharacterName: 'Лиара' })).toMatchObject({
      scene: 'Шторм у маяка.',
    });
  });

  it('a chat without its card plays the stored name, even next to a scenario', () => {
    const character = { description: null, mesExample: null, name: 'Ингрид', personality: null, systemPrompt: null };

    expect(resolvePromptSubject({ card: null, scenario: null, storedCharacterName: 'Ингрид' })).toEqual({
      character,
      mode: 'character',
      scene: null,
    });
    expect(resolvePromptSubject({ card: null, scenario: PICNIC, storedCharacterName: 'Ингрид' })).toEqual({
      character,
      mode: 'character',
      scene: 'Пикник у реки.',
    });
  });

  it('a scenario alone is narrated, its concept standing in for a missing scene', () => {
    expect(resolvePromptSubject({ card: null, scenario: PICNIC, storedCharacterName: null })).toEqual({
      concept: 'Летний день.',
      mode: 'scenario',
      name: 'Пикник',
      scene: 'Пикник у реки.',
    });
    expect(
      resolvePromptSubject({ card: null, scenario: { ...PICNIC, content: null }, storedCharacterName: null }),
    ).toMatchObject({ scene: 'Летний день.' });
  });

  it('a chat with neither is plain', () => {
    expect(resolvePromptSubject({ card: null, scenario: null, storedCharacterName: null })).toEqual({ mode: 'plain' });
  });
});
