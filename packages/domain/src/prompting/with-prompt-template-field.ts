import { InvalidPromptTemplateError, type PromptTemplateField } from './invalid-prompt-template-error.js';
import { PromptTemplateParseError } from './prompt-template-parse-error.js';

export function withPromptTemplateField<T>(field: PromptTemplateField, parse: () => T): T {
  try {
    return parse();
  } catch (error) {
    if (error instanceof PromptTemplateParseError) {
      throw new InvalidPromptTemplateError(field, error);
    }

    throw error;
  }
}
