import { describe, expect, it } from 'vitest';

import { assertWritablePromptTemplate } from './assert-writable-prompt-template.js';
import { InvalidPromptTemplateError } from './invalid-prompt-template-error.js';

const MALFORMED = 'Привет\n{{#if user}}мир';

function write(template: string, stored: string | null) {
  return () => assertWritablePromptTemplate({ field: 'character-first-message', stored, template });
}

describe('assertWritablePromptTemplate', () => {
  it.each([
    '',
    '   ',
    'Просто текст',
    '{{ char }} и {{future.variable}}',
    '{{#if user}}{{user}}{{/if}}',
    '{{',
    '}} {{{',
  ])('accepts %j', (template) => {
    expect(write(template, null)).not.toThrow();
  });

  it('refuses a malformed template and names its field', () => {
    expect(write(MALFORMED, null)).toThrow(InvalidPromptTemplateError);
    expect(write(MALFORMED, null)).toThrow(expect.objectContaining({ field: 'character-first-message' }));
  });

  it('lets through a malformed template that is already stored, whatever its line endings and edge spaces', () => {
    expect(write(MALFORMED, MALFORMED)).not.toThrow();
    expect(write(MALFORMED, `  ${MALFORMED.replace('\n', '\r\n')}\r\n`)).not.toThrow();
  });

  it('refuses a malformed template that differs from the stored malformed one', () => {
    expect(write(`${MALFORMED}!`, MALFORMED)).toThrow(InvalidPromptTemplateError);
  });
});
