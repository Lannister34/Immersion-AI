import {
  type BranchChatCommand,
  BranchChatCommandSchema,
  type BranchChatResponse,
  BranchChatResponseSchema,
} from '@immersion/contracts/chats';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function branchChat(
  sourceChatId: string,
  command: BranchChatCommand,
  options?: ApiRequestOptions,
): Promise<BranchChatResponse> {
  return apiClient.post(
    `/api/chats/${encodeURIComponent(sourceChatId)}/branch`,
    command,
    BranchChatCommandSchema,
    BranchChatResponseSchema,
    options,
  );
}
