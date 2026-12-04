import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function deleteCharacter(characterId: string, options?: ApiRequestOptions): Promise<void> {
  return apiClient.deleteWithoutContent(`/api/characters/${encodeURIComponent(characterId)}`, options);
}
