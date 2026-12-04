import {
  type CharacterDetailResponse,
  CharacterDetailResponseSchema,
  type UploadCharacterAvatarCommand,
  UploadCharacterAvatarCommandSchema,
} from '@immersion/contracts/characters';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function uploadCharacterAvatar(
  characterId: string,
  command: UploadCharacterAvatarCommand,
  options?: ApiRequestOptions,
): Promise<CharacterDetailResponse> {
  return apiClient.put(
    `/api/characters/${encodeURIComponent(characterId)}/avatar`,
    command,
    UploadCharacterAvatarCommandSchema,
    CharacterDetailResponseSchema,
    options,
  );
}

export function deleteCharacterAvatar(characterId: string, options?: ApiRequestOptions): Promise<void> {
  return apiClient.deleteWithoutContent(`/api/characters/${encodeURIComponent(characterId)}/avatar`, options);
}
