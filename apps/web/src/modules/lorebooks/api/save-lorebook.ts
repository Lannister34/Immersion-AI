import {
  type LorebookDetailResponse,
  LorebookDetailResponseSchema,
  type SaveLorebookCommand,
  SaveLorebookCommandSchema,
} from '@immersion/contracts/lorebooks';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function updateLorebook(
  lorebookId: string,
  command: SaveLorebookCommand,
  options?: ApiRequestOptions,
): Promise<LorebookDetailResponse> {
  return apiClient.put(
    `/api/lorebooks/${encodeURIComponent(lorebookId)}`,
    command,
    SaveLorebookCommandSchema,
    LorebookDetailResponseSchema,
    options,
  );
}

export function createLorebook(
  command: SaveLorebookCommand,
  options?: ApiRequestOptions,
): Promise<LorebookDetailResponse> {
  return apiClient.post('/api/lorebooks', command, SaveLorebookCommandSchema, LorebookDetailResponseSchema, options);
}
