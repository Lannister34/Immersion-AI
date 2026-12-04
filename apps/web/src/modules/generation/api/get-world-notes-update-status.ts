import {
  type WorldNotesUpdateStatusResponse,
  WorldNotesUpdateStatusResponseSchema,
} from '@immersion/contracts/generation';

import { apiGet } from '../../../shared/api/client';

export function getWorldNotesUpdateStatus(chatId: string): Promise<WorldNotesUpdateStatusResponse> {
  return apiGet(`/api/generation/world-notes/${encodeURIComponent(chatId)}`, WorldNotesUpdateStatusResponseSchema);
}
