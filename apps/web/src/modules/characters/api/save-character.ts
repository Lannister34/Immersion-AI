import {
  type CharacterDetailResponse,
  CharacterDetailResponseSchema,
  type SaveCharacterCommand,
  SaveCharacterCommandSchema,
} from '@immersion/contracts/characters';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function updateCharacter(
  characterId: string,
  command: SaveCharacterCommand,
  options?: ApiRequestOptions,
): Promise<CharacterDetailResponse> {
  return apiClient.put(
    `/api/characters/${encodeURIComponent(characterId)}`,
    command,
    SaveCharacterCommandSchema,
    CharacterDetailResponseSchema,
    options,
  );
}

export function createCharacter(
  command: SaveCharacterCommand,
  options?: ApiRequestOptions,
): Promise<CharacterDetailResponse> {
  return apiClient.post('/api/characters', command, SaveCharacterCommandSchema, CharacterDetailResponseSchema, options);
}
