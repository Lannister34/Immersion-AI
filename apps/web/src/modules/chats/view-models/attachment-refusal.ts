import { CHAT_MESSAGE_MAX_ATTACHMENTS, IMAGE_UPLOAD_MAX_MEGABYTES } from '@immersion/contracts/fields';

import { findImageUploadRefusal } from '../../../shared/lib/image-upload-refusal';

const TOO_LARGE_MESSAGE = `Изображение больше ${IMAGE_UPLOAD_MAX_MEGABYTES} МБ.`;

export interface AttachmentRefusalInput {
  attachedCount: number;
  files: readonly Pick<File, 'size' | 'type'>[];
  uploadingCount: number;
}

export function findAttachmentRefusal({ attachedCount, files, uploadingCount }: AttachmentRefusalInput): string | null {
  for (const file of files) {
    const refusal = findImageUploadRefusal(file, { tooLargeMessage: TOO_LARGE_MESSAGE });

    if (refusal) {
      return refusal;
    }
  }

  if (files.length > CHAT_MESSAGE_MAX_ATTACHMENTS - attachedCount - uploadingCount) {
    return `К одному сообщению можно приложить не больше ${CHAT_MESSAGE_MAX_ATTACHMENTS} изображений.`;
  }

  return null;
}
