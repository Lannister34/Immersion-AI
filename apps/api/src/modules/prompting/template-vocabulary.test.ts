import {
  TEMPLATE_VARIABLE_ALIASES,
  TEMPLATE_VARIABLE_KEYS,
  type TemplateVariableAlias,
} from '@immersion/contracts/templates';
import {
  buildPromptVariableValues,
  promptVariableAliases,
  promptVariableKeys,
  renderPromptTemplate,
} from '@immersion/domain/prompting';
import { describe, expect, it } from 'vitest';

const VALUES = buildPromptVariableValues({
  character: { description: 'Смотритель.', mesExample: 'Тише.', name: 'Мира', personality: 'Спокойная.' },
  scenario: { content: 'Маяк, ночь.' },
  user: { name: 'Алексей', persona: 'Рыбак.' },
});

const TEXT_BY_ALIAS: Readonly<Record<TemplateVariableAlias, string>> = {
  char: 'Мира',
  description: 'Смотритель.',
  mesExample: 'Тише.',
  personality: 'Спокойная.',
  scenario: 'Маяк, ночь.',
  user: 'Алексей',
  userPersona: 'Рыбак.',
};

describe('the published template vocabulary', () => {
  it('publishes exactly the aliases and keys the domain registry resolves', () => {
    expect(TEMPLATE_VARIABLE_KEYS).toEqual(promptVariableAliases);
    expect([...TEMPLATE_VARIABLE_ALIASES].sort()).toEqual(Object.keys(promptVariableAliases).sort());
    expect(Object.values(TEMPLATE_VARIABLE_KEYS).sort()).toEqual([...promptVariableKeys].sort());
  });

  it.each(TEMPLATE_VARIABLE_ALIASES)('renders %s by its alias and key, spaces inside the braces included', (alias) => {
    const text = TEXT_BY_ALIAS[alias];

    for (const name of [alias, TEMPLATE_VARIABLE_KEYS[alias]]) {
      expect(renderPromptTemplate(`{{${name}}}|{{\n ${name}\t}}|{{ #if ${name} }}да{{/if}}`, VALUES).output).toBe(
        `${text}|${text}|да`,
      );
    }
  });

  it.each([
    '{{User}}',
    '{{constructor}}',
    '{{__proto__}}',
    '{{#if\tuser}}',
    '{{{user}}}',
    '{{ {{user}}',
    '{{}}',
  ])('leaves %j without a value', (template) => {
    expect(renderPromptTemplate(template, VALUES).output).not.toContain(TEXT_BY_ALIAS.user);
  });

  it.each<[TemplateVariableAlias, 'character.exampleDialogue' | 'scenario.content']>([
    ['mesExample', 'character.exampleDialogue'],
    ['scenario', 'scenario.content'],
  ])('leaves {{%s}} unexpanded inside the text that fills it', (alias, key) => {
    const text = `до {{${alias}}} после`;

    expect(renderPromptTemplate(`{{${alias}}}`, { ...VALUES, [key]: text }).output).toBe(`до ${text} после`);
  });
});
