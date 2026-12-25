import { describe, expect, it } from 'vitest';

import { assembleBasePrompt } from './assemble-base-prompt.js';
import { InvalidPromptTemplateError, type PromptTemplateField } from './invalid-prompt-template-error.js';
import { type BuildPromptInputSnapshotInput, buildPromptInputSnapshot } from './prompt-input-snapshot.js';
import { PromptTemplateParseError } from './prompt-template-parse-error.js';

const MALFORMED = '{{#if user}}broken';

const CHARACTER = { description: null, mesExample: null, name: 'Morgan', personality: null, systemPrompt: null };

describe('assemble base prompt', () => {
  it('prefers chat overrides and returns the normalized assembled prompt', () => {
    const snapshot = buildPromptInputSnapshot({
      character: {
        description: 'Private detective.',
        mesExample: null,
        name: 'Morgan',
        personality: 'Reserved',
        systemPrompt: '{{char}} is wary of {{user}}.',
      },
      chatSystemPrompt: '  {{char}} watches {{user}}.\n\n\n{{#if userPersona}}Persona: {{userPersona}}{{/if}}  ',
      settings: {
        defaultSystemPromptTemplate: 'DEFAULT_PROMPT',
        systemPromptTemplate: 'SETTINGS_PROMPT',
      },
      user: {
        name: 'Alex',
        persona: 'Witness',
      },
    });

    const result = assembleBasePrompt(snapshot);

    expect(result).toEqual({
      diagnostics: {
        cyclicVariables: [],
        invalidVariableTemplates: [],
        truncatedExpansions: [],
        unknownConditions: [],
        unresolvedVariables: [],
      },
      prompt: 'Morgan watches Alex.\n\nPersona: Witness',
      source: {
        kind: 'chat-override',
        template: '  {{char}} watches {{user}}.\n\n\n{{#if userPersona}}Persona: {{userPersona}}{{/if}}  ',
      },
      variableValues: {
        'character.description': 'Private detective.',
        'character.exampleDialogue': null,
        'character.name': 'Morgan',
        'character.personality': 'Reserved',
        'scenario.content': null,
        'user.name': 'Alex',
        'user.persona': 'Witness',
      },
    });
  });

  it('uses the character override when chat overrides are absent', () => {
    const snapshot = buildPromptInputSnapshot({
      character: {
        description: 'Private detective.',
        mesExample: null,
        name: 'Morgan',
        personality: 'Reserved',
        systemPrompt: '{{char}} distrusts {{user}}.',
      },
      settings: {
        defaultSystemPromptTemplate: 'DEFAULT_PROMPT',
        systemPromptTemplate: 'SETTINGS_PROMPT',
      },
      user: {
        name: 'Alex',
      },
    });

    const result = assembleBasePrompt(snapshot);

    expect(result.source).toEqual({
      kind: 'character-override',
      template: '{{char}} distrusts {{user}}.',
    });
    expect(result.prompt).toBe('Morgan distrusts Alex.');
  });

  it('uses the settings template when neither the chat nor the character overrides it', () => {
    const snapshot = buildPromptInputSnapshot({
      character: {
        description: 'Private detective.',
        mesExample: null,
        name: 'Morgan',
        personality: 'Reserved',
        systemPrompt: null,
      },
      settings: {
        defaultSystemPromptTemplate: 'DEFAULT_PROMPT',
        systemPromptTemplate: 'Settings: {{char}} meets {{user}}.',
      },
      user: {
        name: 'Alex',
      },
    });

    const result = assembleBasePrompt(snapshot);

    expect(result.source).toEqual({
      kind: 'settings-template',
      template: 'Settings: {{char}} meets {{user}}.',
    });
    expect(result.prompt).toBe('Settings: Morgan meets Alex.');
  });

  it('keeps an explicit empty chat override as the selected prompt source', () => {
    const snapshot = buildPromptInputSnapshot({
      character: {
        description: 'Private detective.',
        mesExample: null,
        name: 'Morgan',
        personality: 'Reserved',
        systemPrompt: '{{char}} distrusts {{user}}.',
      },
      chatSystemPrompt: '',
      settings: {
        defaultSystemPromptTemplate: 'DEFAULT_PROMPT',
        systemPromptTemplate: 'SETTINGS_PROMPT',
      },
      user: {
        name: 'Alex',
      },
    });

    const result = assembleBasePrompt(snapshot);

    expect(result.source).toEqual({
      kind: 'chat-override',
      template: '',
    });
    expect(result.prompt).toBe('');
  });

  it('preserves renderer diagnostics for unresolved variables', () => {
    const snapshot = buildPromptInputSnapshot({
      settings: {
        defaultSystemPromptTemplate: 'Hello {{future.variable}} and {{user}}.',
      },
      user: {
        name: 'Alex',
      },
    });

    const result = assembleBasePrompt(snapshot);

    expect(result.prompt).toBe('Hello {{future.variable}} and Alex.');
    expect(result.diagnostics.unresolvedVariables).toEqual(['future.variable']);
  });

  it.each<[PromptTemplateField, Partial<BuildPromptInputSnapshotInput>]>([
    ['chat-system-prompt', { chatSystemPrompt: MALFORMED }],
    ['character-system-prompt', { character: { ...CHARACTER, systemPrompt: MALFORMED } }],
    ['profile-system-prompt', { settings: { defaultSystemPromptTemplate: 'x', systemPromptTemplate: MALFORMED } }],
  ])('names %s when the selected template is malformed', (field, source) => {
    const snapshot = buildPromptInputSnapshot({
      settings: { defaultSystemPromptTemplate: 'DEFAULT_PROMPT' },
      user: { name: 'Alex' },
      ...source,
    });

    expect(() => assembleBasePrompt(snapshot)).toThrow(InvalidPromptTemplateError);
    expect(() => assembleBasePrompt(snapshot)).toThrow(expect.objectContaining({ field }));
  });

  it('blames no field of the user when the built-in template is malformed', () => {
    const snapshot = buildPromptInputSnapshot({ settings: { defaultSystemPromptTemplate: MALFORMED }, user: {} });

    expect(() => assembleBasePrompt(snapshot)).toThrow(PromptTemplateParseError);
  });

  it('freezes the assembled result graph', () => {
    const snapshot = buildPromptInputSnapshot({
      settings: {
        defaultSystemPromptTemplate: 'Hello {{user}}.',
      },
      user: {
        name: 'Alex',
      },
    });

    const result = assembleBasePrompt(snapshot);

    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.source)).toBe(true);
    expect(Object.isFrozen(result.diagnostics)).toBe(true);
    expect(Object.isFrozen(result.diagnostics.unresolvedVariables)).toBe(true);
    expect(Object.isFrozen(result.variableValues)).toBe(true);
  });
});
