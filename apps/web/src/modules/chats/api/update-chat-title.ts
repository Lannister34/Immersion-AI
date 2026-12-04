import {
  type UpdateChatTitleCommand,
  UpdateChatTitleCommandSchema,
  type UpdateChatTitleResponse,
  UpdateChatTitleResponseSchema,
} from '@immersion/contracts/chats';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function updateChatTitle(
  chatId: string,
  command: UpdateChatTitleCommand,
  options?: ApiRequestOptions,
): Promise<UpdateChatTitleResponse> {
  return apiClient.patch(
    `/api/chats/${encodeURIComponent(chatId)}/title`,
    command,
    UpdateChatTitleCommandSchema,
    UpdateChatTitleResponseSchema,
    options,
  );
}
