import { describe, expect, it } from 'vitest';

import { parsePromptTemplate } from './prompt-template.js';
import { type PromptTemplateDefect, PromptTemplateParseError } from './prompt-template-parse-error.js';

function parseFailure(template: string): PromptTemplateParseError {
  try {
    parsePromptTemplate(template);
  } catch (error) {
    if (error instanceof PromptTemplateParseError) {
      return error;
    }
    throw error;
  }
  throw new Error('The template parsed.');
}

describe('prompt template parser', () => {
  it('parses canonical placeholders and legacy conditionals', () => {
    const parsed = parsePromptTemplate('{{character.name}}{{#if userPersona}}{{userPersona}}{{/if}}');

    expect(parsed.nodes).toHaveLength(2);
    expect(parsed.nodes[0]).toMatchObject({
      type: 'variable',
      name: 'character.name',
      canonicalKey: 'character.name',
    });
    expect(parsed.nodes[1]).toMatchObject({
      type: 'if',
      condition: 'userPersona',
      canonicalKey: 'user.persona',
    });
  });

  it('nests what a condition wraps, and keeps the text around and between conditions outside it', () => {
    expect(
      parsePromptTemplate('До {{#if user}}привет, {{char}}!{{/if}} между {{#if scenario}}{{/if}}{{unknown}} после'),
    ).toEqual({
      nodes: [
        { type: 'text', value: 'До ' },
        {
          type: 'if',
          condition: 'user',
          canonicalKey: 'user.name',
          children: [
            { type: 'text', value: 'привет, ' },
            { type: 'variable', name: 'char', canonicalKey: 'character.name' },
            { type: 'text', value: '!' },
          ],
        },
        { type: 'text', value: ' между ' },
        { type: 'if', condition: 'scenario', canonicalKey: 'scenario.content', children: [] },
        { type: 'variable', name: 'unknown', canonicalKey: null },
        { type: 'text', value: ' после' },
      ],
    });
  });

  it.each<[string, string, PromptTemplateDefect, string]>([
    ['an unmatched closing block', 'Привет, {{/if}} мир', 'stray-condition-end', 'Привет, {{/if}} мир'],
    ['an unclosed block', '{{#if user}}missing end', 'unclosed-condition', '{{#if user}}missing end'],
    [
      'a nested block',
      '{{#if user}}{{#if char}}x{{/if}}{{/if}}',
      'nested-condition',
      '{{#if user}}{{#if char}}x{{/if}}{{/if}}',
    ],
    ['a condition without a name', 'a{{#if }}b{{/if}}', 'stray-condition-end', 'a{{#if }}b{{/if}}'],
  ])('names the defect and the place of %s', (_, template, defect, nearText) => {
    const error = parseFailure(template);

    expect({ defect: error.defect, nearText: error.nearText }).toEqual({ defect, nearText });
    expect(error.message).not.toContain('Привет');
  });

  it('points at the unclosed block, not at the end of a long text', () => {
    const template = `${'а'.repeat(10_000)} начало {{#if scenario}} конец ${'я'.repeat(10_000)}`;

    expect(parseFailure(template).nearText).toBe(`…${'а'.repeat(22)} начало {{#if scenario}} конец ${'я'.repeat(23)}…`);
  });

  it('keeps the place readable when it is cut inside an emoji, spans lines or names an endless variable', () => {
    const cutEmoji = `${'😀'.repeat(20)}!{{/if}}!${'😀'.repeat(20)}`;

    expect(parseFailure(cutEmoji).nearText).toBe(`…${'😀'.repeat(14)}!{{/if}}!${'😀'.repeat(14)}…`);
    expect(parseFailure('один\r\n\r\n\tдва\n{{/if}}').nearText).toBe('один два {{/if}}');
    expect(parseFailure(`{{#if ${'x'.repeat(5_000)}}}`).nearText).toHaveLength(71);
  });
});
