import {
  type UpdateChatGenerationSettingsCommand,
  UpdateChatGenerationSettingsCommandSchema,
  type UpdateChatGenerationSettingsResponse,
  UpdateChatGenerationSettingsResponseSchema,
} from '@immersion/contracts/chats';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function updateChatGenerationSettings(
  chatId: string,
  command: UpdateChatGenerationSettingsCommand,
  options?: ApiRequestOptions,
): Promise<UpdateChatGenerationSettingsResponse> {
  return apiClient.put(
    `/api/chats/${encodeURIComponent(chatId)}/generation-settings`,
    command,
    UpdateChatGenerationSettingsCommandSchema,
    UpdateChatGenerationSettingsResponseSchema,
    options,
  );
}
