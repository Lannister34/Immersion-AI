import { describe, expect, it } from 'vitest';

import { buildPromptInputSnapshot } from './prompt-input-snapshot.js';

describe('prompt input snapshot', () => {
  it('normalizes optional fields and clones mutable inputs', () => {
    const user = { name: 'Alex', persona: 'Detective' };
    const settings = { defaultSystemPromptTemplate: 'DEFAULT_PROMPT' };

    const snapshot = buildPromptInputSnapshot({ settings, user });

    user.name = 'Mutated';
    settings.defaultSystemPromptTemplate = 'MUTATED_PROMPT';

    expect(snapshot).toEqual({
      character: null,
      chatSystemPrompt: null,
      scenario: null,
      settings: {
        defaultSystemPromptTemplate: 'DEFAULT_PROMPT',
        systemPromptTemplate: null,
      },
      user: {
        name: 'Alex',
        persona: 'Detective',
      },
    });
  });

  it('preserves an empty chat override and the character, scenario, settings and user it is given', () => {
    const input = {
      character: {
        description: 'Private detective.',
        mesExample: '<START>\n{{char}}: Quiet.',
        name: 'Morgan',
        personality: 'Reserved',
        systemPrompt: '{{char}} does not trust {{user}}.',
      },
      chatSystemPrompt: '',
      scenario: {
        content: '{{user}} arrives for a late-night interrogation with {{char}}.',
      },
      settings: {
        defaultSystemPromptTemplate: 'DEFAULT_PROMPT',
        systemPromptTemplate: 'CUSTOM_PROMPT',
      },
      user: {
        name: 'Global Alex',
        persona: 'Negotiator',
      },
    };

    expect(buildPromptInputSnapshot(input)).toEqual(input);
  });

  it('freezes the snapshot graph to keep it immutable after construction', () => {
    const snapshot = buildPromptInputSnapshot({
      character: { description: null, mesExample: null, name: 'Morgan', personality: null, systemPrompt: null },
      scenario: { content: 'Interrogation.' },
      settings: { defaultSystemPromptTemplate: 'DEFAULT_PROMPT' },
      user: { name: 'User' },
    });

    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.character)).toBe(true);
    expect(Object.isFrozen(snapshot.scenario)).toBe(true);
    expect(Object.isFrozen(snapshot.settings)).toBe(true);
    expect(Object.isFrozen(snapshot.user)).toBe(true);
  });
});
