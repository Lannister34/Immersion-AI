import { ProviderGenerationError } from '../../application/generation-errors.js';

export function unreadableProviderReply(summary: string, error: unknown): ProviderGenerationError {
  return error instanceof Error
    ? new ProviderGenerationError(`${summary} (${error.name}).`, { explanation: `${summary}: ${error.message}` })
    : new ProviderGenerationError(`${summary}.`);
}
