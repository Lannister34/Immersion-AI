import { assertWritablePromptTemplate } from '@immersion/domain/prompting';

import type { CharacterFields } from './character-card-store.js';

export type CharacterTemplates = Pick<CharacterFields, 'firstMessage' | 'systemPrompt'>;

export function assertWritableCharacterTemplates(next: CharacterTemplates, stored: CharacterTemplates | null): void {
  assertWritablePromptTemplate({
    field: 'character-system-prompt',
    stored: stored?.systemPrompt ?? null,
    template: next.systemPrompt,
  });
  assertWritablePromptTemplate({
    field: 'character-first-message',
    stored: stored?.firstMessage ?? null,
    template: next.firstMessage,
  });
}
