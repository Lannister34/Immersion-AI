import { InvalidPromptTemplateError } from '@immersion/domain/prompting';

import { describeInvalidPromptTemplate } from '../../prompting/index.js';
import { GenerationProviderUnavailableError } from '../../providers/index.js';
import { PromptExceedsContextError, ProviderGenerationError } from './generation-errors.js';

export function worldNotesUpdateFailureMessage(error: unknown): string | null {
  if (error instanceof InvalidPromptTemplateError) {
    return describeInvalidPromptTemplate(error);
  }

  if (error instanceof ProviderGenerationError) {
    return error.explanation.trim() === '' ? null : error.explanation;
  }

  if (error instanceof PromptExceedsContextError || error instanceof GenerationProviderUnavailableError) {
    return error.message.trim() === '' ? null : error.message;
  }

  return null;
}
