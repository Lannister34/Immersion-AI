import type { GenerationJobId, PromptMissingReferences } from '@immersion/contracts/generation';

import type { LogPort } from '../../../platform/logging/log-port.js';

export interface PromptOwner {
  readonly chatId: string;
  readonly jobId?: GenerationJobId | undefined;
}

export function warnAboutMissingReferences(
  { chatId, jobId }: PromptOwner,
  missingReferences: PromptMissingReferences,
  logger: LogPort,
): void {
  const { characterId, lorebookIds, scenarioId } = missingReferences;

  if (characterId === null && scenarioId === null && lorebookIds.length === 0) {
    return;
  }

  logger.warn(
    { chatId, ...(jobId === undefined ? {} : { jobId }), missingReferences },
    'Generation: the chat refers to library records the prompt goes without',
  );
}
