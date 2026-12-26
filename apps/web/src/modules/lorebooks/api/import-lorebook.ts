import {
  type ImportLorebookCommand,
  ImportLorebookCommandSchema,
  type LorebookDetailResponse,
  LorebookDetailResponseSchema,
} from '@immersion/contracts/lorebooks';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function importLorebook(
  command: ImportLorebookCommand,
  options?: ApiRequestOptions,
): Promise<LorebookDetailResponse> {
  return apiClient.post(
    '/api/lorebooks/import',
    command,
    ImportLorebookCommandSchema,
    LorebookDetailResponseSchema,
    options,
  );
}
