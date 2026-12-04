import {
  type WorldNotesUpdateStatusResponse,
  WorldNotesUpdateStatusResponseSchema,
} from '@immersion/contracts/generation';
import { z } from 'zod';

import { apiPost } from '../../../shared/api/client';

export function refreshWorldNotes(chatId: string): Promise<WorldNotesUpdateStatusResponse> {
  return apiPost(
    `/api/generation/world-notes/${encodeURIComponent(chatId)}/refresh`,
    {},
    z.object({}),
    WorldNotesUpdateStatusResponseSchema,
  );
}
