import {
  TEMPLATE_VARIABLE_ALIASES,
  TEMPLATE_VARIABLE_KEYS,
  type TemplateVariableAlias,
} from '@immersion/contracts/templates';
import { describe, expect, it } from 'vitest';

import { insertTemplatePlaceholder, splitTemplateText, templatePlaceholder } from './template-placeholders';

function marksIn(text: string, variables: readonly TemplateVariableAlias[] = TEMPLATE_VARIABLE_ALIASES): string[] {
  return splitTemplateText(text, variables)
    .filter(({ isPlaceholder }) => isPlaceholder)
    .map(({ value }) => value);
}

describe('splitTemplateText', () => {
  it('marks placeholders and keeps the surrounding text', () => {
    expect(splitTemplateText('Привет, {{user}}! Я {{char}}.', TEMPLATE_VARIABLE_ALIASES)).toEqual([
      { isPlaceholder: false, value: 'Привет, ' },
      { isPlaceholder: true, value: '{{user}}' },
      { isPlaceholder: false, value: '! Я ' },
      { isPlaceholder: true, value: '{{char}}' },
      { isPlaceholder: false, value: '.' },
    ]);
  });

  it.each(TEMPLATE_VARIABLE_ALIASES)('highlights {{%s}} by its alias and by its canonical key', (alias) => {
    const text = `${templatePlaceholder(alias)}, {{${TEMPLATE_VARIABLE_KEYS[alias]}}}`;

    expect(marksIn(text)).toEqual(text.split(', '));
  });

  it.each(['{{ scenario }}', '{{user.persona}}', '{{\n\tuser\u00a0}}'])('highlights %j', (text) => {
    expect(marksIn(text)).toEqual([text]);
  });

  it('highlights a condition by the variable it names, and not the end of the block', () => {
    expect(marksIn('{{#if userPersona}}Персона{{/if}} {{ #if  user.name }}имя{{/if}} {{#if mood}}нет{{/if}}')).toEqual([
      '{{#if userPersona}}',
      '{{ #if  user.name }}',
    ]);
  });

  it.each([
    '{{User}}',
    '{{CHAR}}',
    '{{mesexample}}',
    '{{system}}',
    '{{constructor}}',
    '{{__proto__}}',
    '{{#if toString}}',
    '{{#if}}',
    '{{#if\tuser}}',
    '{{character}}',
    '{{characterXname}}',
    '{{{user}}}',
    '{{ {{user}}',
    '{{}}',
    '{{user}',
    '{user}',
  ])('does not highlight %j', (text) => {
    expect(splitTemplateText(text, TEMPLATE_VARIABLE_ALIASES)).toEqual([{ isPlaceholder: false, value: text }]);
  });

  it('highlights only the variables of the field, under both of their names', () => {
    const text = '{{user}} {{user.name}} {{scenario}} {{scenario.content}}';

    expect(marksIn(text, ['user'])).toEqual(['{{user}}', '{{user.name}}']);
    expect(marksIn(text, [])).toEqual([]);
  });

  it('gives back the whole text, whatever it holds', () => {
    const text = '\r\n{{user}}{{char}}😀{{User}} {{#if char}}\tда{{/if}} {{{user}}} }}{{ 日本\u0000 {{';

    expect(
      splitTemplateText(text, TEMPLATE_VARIABLE_ALIASES)
        .map(({ value }) => value)
        .join(''),
    ).toBe(text);
    expect(splitTemplateText('', TEMPLATE_VARIABLE_ALIASES)).toEqual([]);
  });
});

describe('insertTemplatePlaceholder', () => {
  it('inserts at the caret and reports the next caret position', () => {
    expect(insertTemplatePlaceholder('Привет, !', 8, 8, '{{user}}')).toEqual({
      caret: 16,
      value: 'Привет, {{user}}!',
    });
  });

  it('inserts {{userPersona}} at the caret', () => {
    expect(insertTemplatePlaceholder('Это .', 4, 4, templatePlaceholder('userPersona'))).toEqual({
      caret: 19,
      value: 'Это {{userPersona}}.',
    });
  });

  it('replaces the current selection', () => {
    expect(insertTemplatePlaceholder('Привет, Миша!', 8, 12, '{{user}}')).toEqual({
      caret: 16,
      value: 'Привет, {{user}}!',
    });
  });

  it('clamps positions outside the value', () => {
    expect(insertTemplatePlaceholder('Ок', 99, 99, '{{char}}')).toEqual({
      caret: 10,
      value: 'Ок{{char}}',
    });
  });
});
