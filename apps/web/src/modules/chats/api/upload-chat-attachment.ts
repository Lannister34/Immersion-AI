import {
  type UploadChatAttachmentCommand,
  UploadChatAttachmentCommandSchema,
  type UploadChatAttachmentResponse,
  UploadChatAttachmentResponseSchema,
} from '@immersion/contracts/chats';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function uploadChatAttachment(
  chatId: string,
  command: UploadChatAttachmentCommand,
  options?: ApiRequestOptions,
): Promise<UploadChatAttachmentResponse> {
  return apiClient.post(
    `/api/chats/${encodeURIComponent(chatId)}/attachments`,
    command,
    UploadChatAttachmentCommandSchema,
    UploadChatAttachmentResponseSchema,
    options,
  );
}
