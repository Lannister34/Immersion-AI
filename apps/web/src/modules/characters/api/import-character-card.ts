import {
  type CharacterDetailResponse,
  CharacterDetailResponseSchema,
  type ImportCharacterCardCommand,
  ImportCharacterCardCommandSchema,
} from '@immersion/contracts/characters';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function importCharacterCard(
  command: ImportCharacterCardCommand,
  options?: ApiRequestOptions,
): Promise<CharacterDetailResponse> {
  return apiClient.post(
    '/api/characters/import',
    command,
    ImportCharacterCardCommandSchema,
    CharacterDetailResponseSchema,
    options,
  );
}
