import { describe, expect, it } from 'vitest';

import { PromptTemplateParseError, parsePromptTemplate } from './prompt-template.js';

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

  it('throws on unmatched closing blocks', () => {
    expect(() => parsePromptTemplate('{{/if}}')).toThrowError(PromptTemplateParseError);
  });

  it('throws on unclosed blocks', () => {
    expect(() => parsePromptTemplate('{{#if user}}missing end')).toThrowError(PromptTemplateParseError);
  });

  it('throws on nested conditional blocks to keep the first slice narrow', () => {
    expect(() => parsePromptTemplate('{{#if user}}{{#if char}}x{{/if}}{{/if}}')).toThrowError(PromptTemplateParseError);
  });
});
