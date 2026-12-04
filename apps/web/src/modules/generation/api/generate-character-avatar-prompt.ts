import {
  type CharacterDraftFields,
  GenerateCharacterAvatarPromptCommandSchema,
  type GenerateCharacterAvatarPromptResponse,
  GenerateCharacterAvatarPromptResponseSchema,
} from '@immersion/contracts/generation';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';
import { GENERATION_REQUEST_TIMEOUT_MS } from '../../../shared/api/request-timeouts';

export function generateCharacterAvatarPrompt(
  card: CharacterDraftFields,
  options?: ApiRequestOptions,
): Promise<GenerateCharacterAvatarPromptResponse> {
  return apiClient.post(
    '/api/generation/character-avatar-prompt',
    { card },
    GenerateCharacterAvatarPromptCommandSchema,
    GenerateCharacterAvatarPromptResponseSchema,
    { timeoutMs: GENERATION_REQUEST_TIMEOUT_MS, ...options },
  );
}
