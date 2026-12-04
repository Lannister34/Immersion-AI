import { InvalidChatGenerationSettingsResolutionError } from '../../prompting/index.js';
import { GenerationProviderUnavailableError } from '../../providers/index.js';
import { PromptExceedsContextError, ProviderGenerationError } from './generation-errors.js';

export function worldNotesUpdateFailureMessage(error: unknown): string | null {
  if (
    error instanceof ProviderGenerationError ||
    error instanceof PromptExceedsContextError ||
    error instanceof GenerationProviderUnavailableError ||
    error instanceof InvalidChatGenerationSettingsResolutionError
  ) {
    return error.message.trim() === '' ? null : error.message;
  }

  return null;
}
