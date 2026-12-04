import {
  type WorldNotesUpdateStatusResponse,
  WorldNotesUpdateStatusResponseSchema,
} from '@immersion/contracts/generation';
import { z } from 'zod';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function refreshWorldNotes(
  chatId: string,
  options?: ApiRequestOptions,
): Promise<WorldNotesUpdateStatusResponse> {
  return apiClient.post(
    `/api/generation/world-notes/${encodeURIComponent(chatId)}/refresh`,
    {},
    z.object({}),
    WorldNotesUpdateStatusResponseSchema,
    options,
  );
}
