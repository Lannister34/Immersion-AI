import { describe, expect, it } from 'vitest';

import { resolvePromptTemplateSource } from './prompt-source.js';

const currentDefaultPrompt = 'CURRENT_DEFAULT_PROMPT';

describe('prompt template source precedence', () => {
  it('prefers chat overrides over every lower-priority source', () => {
    const result = resolvePromptTemplateSource({
      chatSystemPrompt: 'chat override',
      characterSystemPrompt: 'character override',
      defaultSystemPromptTemplate: currentDefaultPrompt,
      settingsSystemPromptTemplate: 'settings template',
    });

    expect(result).toEqual({
      kind: 'chat-override',
      template: 'chat override',
    });
  });

  it('treats an empty chat override as an explicit override', () => {
    const result = resolvePromptTemplateSource({
      chatSystemPrompt: '',
      characterSystemPrompt: 'character override',
      defaultSystemPromptTemplate: currentDefaultPrompt,
      settingsSystemPromptTemplate: 'settings template',
    });

    expect(result).toEqual({
      kind: 'chat-override',
      template: '',
    });
  });

  it('uses character overrides when chat overrides are absent', () => {
    const result = resolvePromptTemplateSource({
      characterSystemPrompt: '{{char}} watches {{user}} closely.',
      defaultSystemPromptTemplate: currentDefaultPrompt,
      settingsSystemPromptTemplate: 'settings template',
    });

    expect(result).toEqual({
      kind: 'character-override',
      template: '{{char}} watches {{user}} closely.',
    });
  });

  it('does not treat an empty character override as authoritative', () => {
    const result = resolvePromptTemplateSource({
      characterSystemPrompt: '',
      defaultSystemPromptTemplate: currentDefaultPrompt,
      settingsSystemPromptTemplate: 'settings template',
    });

    expect(result).toEqual({
      kind: 'settings-template',
      template: 'settings template',
    });
  });

  it('uses the built-in default when the settings template is missing', () => {
    const result = resolvePromptTemplateSource({
      defaultSystemPromptTemplate: currentDefaultPrompt,
    });

    expect(result).toEqual({
      kind: 'default-template',
      template: currentDefaultPrompt,
    });
  });

  it('uses the customized settings template over the built-in default', () => {
    const result = resolvePromptTemplateSource({
      defaultSystemPromptTemplate: currentDefaultPrompt,
      settingsSystemPromptTemplate: 'custom settings template',
    });

    expect(result).toEqual({
      kind: 'settings-template',
      template: 'custom settings template',
    });
  });

  it('allows an empty custom settings template', () => {
    const result = resolvePromptTemplateSource({
      defaultSystemPromptTemplate: currentDefaultPrompt,
      settingsSystemPromptTemplate: '',
    });

    expect(result).toEqual({
      kind: 'settings-template',
      template: '',
    });
  });
});
