import { describe, expect, it } from 'vitest';

import { buildPromptVariableValues, type PromptVariableSource } from './prompt-variable-values.js';

const NOBODY: PromptVariableSource = { character: null, scenario: null, user: { name: null, persona: null } };

describe('prompt variable values', () => {
  it('projects the current canonical prompt variables from the character, the scenario and the user', () => {
    expect(
      buildPromptVariableValues({
        character: {
          description: 'Private detective.',
          mesExample: '<START>\n{{char}}: Quiet.',
          name: 'Morgan',
          personality: 'Reserved',
        },
        scenario: { content: '{{user}} arrives for a late-night interrogation with {{char}}.' },
        user: { name: 'Alex', persona: 'Witness' },
      }),
    ).toEqual({
      'character.description': 'Private detective.',
      'character.exampleDialogue': '<START>\n{{char}}: Quiet.',
      'character.name': 'Morgan',
      'character.personality': 'Reserved',
      'scenario.content': '{{user}} arrives for a late-night interrogation with {{char}}.',
      'user.name': 'Alex',
      'user.persona': 'Witness',
    });
  });

  it('leaves the character and scenario variables empty when the chat has neither', () => {
    expect(buildPromptVariableValues(NOBODY)).toEqual({
      'character.description': null,
      'character.exampleDialogue': null,
      'character.name': null,
      'character.personality': null,
      'scenario.content': null,
      'user.name': null,
      'user.persona': null,
    });
  });

  it.each(['Алексей 🌙', '   ', ''])('renders the user name %j as given, with no fallback of its own', (name) => {
    expect(buildPromptVariableValues({ ...NOBODY, user: { name, persona: null } })['user.name']).toBe(name);
  });

  it('freezes the projected values object', () => {
    expect(Object.isFrozen(buildPromptVariableValues(NOBODY))).toBe(true);
  });
});
