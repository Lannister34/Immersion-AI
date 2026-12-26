import { describe, expect, it } from 'vitest';

import { type AssembleSystemPromptInput, assembleSystemPrompt } from './assemble-system-prompt.js';
import { buildLorebookSections } from './build-lorebook-sections.js';
import type { PromptSubject } from './prompt-subject.js';
import type { TriggeredLorebook } from './select-triggered-lorebooks.js';

const CHARACTER: PromptSubject = {
  character: {
    description: 'Подруга {{user}}.',
    mesExample: null,
    name: 'Лиара',
    personality: '{{#if user}}не закрыт',
    systemPrompt: null,
  },
  mode: 'character',
  scene: null,
};

const SCENARIO: PromptSubject = {
  concept: 'Летний день.',
  mode: 'scenario',
  name: 'Пикник',
  scene: 'Пикник у реки.',
};

const WORLD: TriggeredLorebook = {
  entries: [
    { content: 'Маяк погас.', keys: ['маяк'], priority: 5 },
    { content: 'Река замёрзла.', keys: ['река'], priority: 0 },
  ],
  name: 'Мир',
};

const WORLD_CONTEXT = 'World context:\nLorebook «Мир»:\n- (маяк): Маяк погас.\n- (река): Река замёрзла.';

function assemble(input: Partial<AssembleSystemPromptInput>): ReturnType<typeof assembleSystemPrompt> {
  return assembleSystemPrompt({
    additionalInstructions: null,
    chatSystemPrompt: null,
    lorebooks: [],
    profile: { responseLanguage: 'none', systemPromptTemplate: '', userPersona: '' },
    subject: { mode: 'plain' },
    userName: 'Вера',
    ...input,
  });
}

describe('assembleSystemPrompt', () => {
  it('puts the lorebooks first, then the template, the language rule and the additional instructions', () => {
    const { lorebookEntryCount, source, text } = assemble({
      additionalInstructions: 'Коротко.',
      lorebooks: [WORLD, { entries: [{ content: 'Чайки спят.', keys: ['чайка'], priority: 9 }], name: 'Мир' }],
      profile: { responseLanguage: 'ru', systemPromptTemplate: '  Веди {{char}}.  ', userPersona: '' },
      subject: SCENARIO,
    });

    expect(source.kind).toBe('settings-template');
    expect(lorebookEntryCount).toBe(3);
    expect(text).toBe(
      [
        WORLD_CONTEXT,
        'Lorebook «Мир»:\n- (чайка): Чайки спят.',
        'Веди Пикник.',
        'Answer in Russian unless the user explicitly asks for another language.',
        'Коротко.',
      ].join('\n\n'),
    );
  });

  it('keeps the lorebooks and the additional instructions in a plain chat, without the profile', () => {
    const { source, text } = assemble({
      additionalInstructions: 'Коротко.',
      lorebooks: [WORLD],
      profile: { responseLanguage: 'ru', systemPromptTemplate: 'Веди {{char}}.', userPersona: 'Археолог.' },
    });

    expect(source).toEqual({ kind: 'default-template', template: '' });
    expect(text).toBe(`${WORLD_CONTEXT}\n\nКоротко.`);
  });

  it('sends nothing beside a prompt written in the chat, blank or not', () => {
    const input = { additionalInstructions: 'Коротко.', lorebooks: [WORLD], subject: SCENARIO };

    expect(assemble({ ...input, chatSystemPrompt: 'Свой: {{scenario}}' })).toMatchObject({
      lorebookEntryCount: 0,
      text: 'Свой: Пикник у реки.',
    });
    expect(assemble({ ...input, chatSystemPrompt: ' ' })).toMatchObject({ lorebookEntryCount: 0, text: null });
  });

  it('keeps a card field with a broken condition as written in the built-in prompt and reports it', () => {
    const { diagnostics, text } = assemble({ subject: CHARACTER });

    expect(text).toContain('Подруга Вера.\n\n{{#if user}}не закрыт\n\n');
    expect(diagnostics.invalidVariableTemplates).toEqual(['character.personality']);
  });

  it.each([
    '{{user}} ждёт {{char}}.',
    '{{#if user}}Идёт дождь.{{/if}}',
    '{{#if user}}не закрыт',
  ])('keeps %j in a lorebook entry as written, beside a template that renders', (content) => {
    const { diagnostics, text } = assemble({
      lorebookSections: buildLorebookSections([{ entries: [{ content, keys: ['маяк'], priority: 0 }], name: 'Мир' }]),
      profile: { responseLanguage: 'none', systemPromptTemplate: '{{user}} ведёт {{char}}.', userPersona: '' },
      subject: SCENARIO,
    });

    expect(text?.split('\n\n').slice(0, 2)).toEqual([
      `World context:\nLorebook «Мир»:\n- (маяк): ${content}`,
      'Вера ведёт Пикник.',
    ]);
    expect(diagnostics.invalidVariableTemplates).toEqual([]);
  });
});
