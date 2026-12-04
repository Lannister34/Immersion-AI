import {
  type WorldNotesUpdateStatusResponse,
  WorldNotesUpdateStatusResponseSchema,
} from '@immersion/contracts/generation';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function getWorldNotesUpdateStatus(
  chatId: string,
  options?: ApiRequestOptions,
): Promise<WorldNotesUpdateStatusResponse> {
  return apiClient.get(
    `/api/generation/world-notes/${encodeURIComponent(chatId)}`,
    WorldNotesUpdateStatusResponseSchema,
    options,
  );
}
