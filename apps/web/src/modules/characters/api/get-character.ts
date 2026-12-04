import { type CharacterDetailResponse, CharacterDetailResponseSchema } from '@immersion/contracts/characters';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function getCharacter(characterId: string, options?: ApiRequestOptions): Promise<CharacterDetailResponse> {
  return apiClient.get(`/api/characters/${encodeURIComponent(characterId)}`, CharacterDetailResponseSchema, options);
}
