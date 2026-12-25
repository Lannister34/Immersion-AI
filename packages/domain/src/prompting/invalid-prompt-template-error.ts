import type { PromptTemplateParseError } from './prompt-template-parse-error.js';

export type PromptTemplateField =
  | 'character-first-message'
  | 'character-system-prompt'
  | 'chat-system-prompt'
  | 'library-prompt-text'
  | 'profile-system-prompt'
  | 'scenario-first-message';

export class InvalidPromptTemplateError extends Error {
  constructor(
    readonly field: PromptTemplateField,
    readonly reason: PromptTemplateParseError,
  ) {
    super(`Malformed prompt template in ${field}: ${reason.message}`);
    this.name = 'InvalidPromptTemplateError';
  }
}
