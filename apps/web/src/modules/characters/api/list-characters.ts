import { type CharacterListResponse, CharacterListResponseSchema } from '@immersion/contracts/characters';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function listCharacters(options?: ApiRequestOptions): Promise<CharacterListResponse> {
  return apiClient.get('/api/characters', CharacterListResponseSchema, options);
}
