import type { PromptMissingReferences } from '@immersion/contracts/generation';

import type { LogPort } from '../../../platform/logging/log-port.js';

export function warnAboutMissingReferences(
  chatId: string,
  missingReferences: PromptMissingReferences,
  logger: LogPort,
): void {
  const { characterId, lorebookIds, scenarioId } = missingReferences;

  if (characterId === null && scenarioId === null && lorebookIds.length === 0) {
    return;
  }

  logger.warn({ chatId, missingReferences }, 'Generation: the chat refers to library records the prompt goes without');
}
