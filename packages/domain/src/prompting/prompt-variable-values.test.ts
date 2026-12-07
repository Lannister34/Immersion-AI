import { describe, expect, it } from 'vitest';

import { buildPromptInputSnapshot } from './prompt-input-snapshot.js';
import { buildPromptVariableValues } from './prompt-variable-values.js';

describe('prompt variable values', () => {
  it('projects the current canonical prompt variables from the snapshot', () => {
    const snapshot = buildPromptInputSnapshot({
      character: {
        description: 'Private detective.',
        mesExample: '<START>\n{{char}}: Quiet.',
        name: 'Morgan',
        personality: 'Reserved',
        systemPrompt: '{{char}} does not trust {{user}}.',
      },
      chat: {
        id: 'chat-1',
      },
      generation: {
        maxContextTokens: 8192,
        replyMaxTokens: 600,
        trimStrategy: 'trim_middle',
      },
      scenario: {
        content: '{{user}} arrives for a late-night interrogation with {{char}}.',
        name: 'Interrogation',
      },
      settings: {
        defaultSystemPromptTemplate: 'DEFAULT_PROMPT',
        responseLanguage: 'ru',
        thinkingEnabled: true,
      },
      user: {
        name: 'Alex',
        persona: 'Witness',
      },
    });

    expect(buildPromptVariableValues(snapshot)).toEqual({
      'character.description': 'Private detective.',
      'character.exampleDialogue': '<START>\n{{char}}: Quiet.',
      'character.name': 'Morgan',
      'character.personality': 'Reserved',
      'scenario.content': '{{user}} arrives for a late-night interrogation with {{char}}.',
      'user.name': 'Alex',
      'user.persona': 'Witness',
    });
  });

  it('renders the user name it is given, with no fallback of its own', () => {
    const snapshotFor = (user?: { name?: string | null }) =>
      buildPromptInputSnapshot({
        chat: {
          id: 'chat-2',
        },
        generation: {
          maxContextTokens: 8192,
          replyMaxTokens: 600,
          trimStrategy: 'trim_middle',
        },
        settings: {
          defaultSystemPromptTemplate: 'DEFAULT_PROMPT',
          responseLanguage: 'ru',
          thinkingEnabled: true,
        },
        ...(user ? { user } : {}),
      });

    expect(buildPromptVariableValues(snapshotFor({ name: 'Алексей 🌙' }))['user.name']).toBe('Алексей 🌙');
    expect(buildPromptVariableValues(snapshotFor({ name: '   ' }))['user.name']).toBe('   ');
    expect(buildPromptVariableValues(snapshotFor({ name: '' }))['user.name']).toBe('');
    expect(buildPromptVariableValues(snapshotFor())).toMatchObject({
      'user.name': null,
      'user.persona': null,
    });
  });

  it('freezes the projected values object', () => {
    const snapshot = buildPromptInputSnapshot({
      chat: {
        id: 'chat-5',
      },
      generation: {
        maxContextTokens: 8192,
        replyMaxTokens: 600,
        trimStrategy: 'trim_middle',
      },
      settings: {
        defaultSystemPromptTemplate: 'DEFAULT_PROMPT',
        responseLanguage: 'ru',
        thinkingEnabled: true,
      },
      user: {
        name: 'Alex',
      },
    });

    expect(Object.isFrozen(buildPromptVariableValues(snapshot))).toBe(true);
  });
});
