import type { PromptTemplateField } from './invalid-prompt-template-error.js';
import { parsePromptTemplate } from './prompt-template.js';
import { withPromptTemplateField } from './with-prompt-template-field.js';

export interface PromptTemplateWrite {
  readonly field: PromptTemplateField;
  readonly stored: string | null;
  readonly template: string;
}

function comparableText(template: string): string {
  return template.replace(/\r\n?/g, '\n').trim();
}

export function assertWritablePromptTemplate({ field, stored, template }: PromptTemplateWrite): void {
  if (stored !== null && comparableText(stored) === comparableText(template)) {
    return;
  }

  withPromptTemplateField(field, () => parsePromptTemplate(template));
}
