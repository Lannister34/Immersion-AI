import { CHAT_TEXT_LIMITS } from './chat-text-limits';

interface ComposerActionsInput {
  attachmentCount: number;
  blockReason: string | undefined;
  hasActiveJob: boolean;
  isEditingMessage: boolean;
  isGeneratingFirstMessage: boolean;
  isReplyStarting: boolean;
  isSendingMessage: boolean;
  isUploadingAttachment: boolean;
  modelAcceptsImages: boolean;
  text: string;
}

export interface ComposerActions {
  canAttachImages: boolean;
  canSend: boolean;
  sendRefusal: string | null;
}

export const IMAGES_NEED_VISION_MODEL =
  'Загруженная модель работает только с текстом. Уберите изображения, чтобы отправить сообщение, или запустите модель, которая их принимает.';

const MESSAGE_TOO_LONG = `Сообщение длиннее ${CHAT_TEXT_LIMITS.message.toLocaleString('ru-RU')} символов. Сократите его, чтобы отправить.`;

function describeSendRefusal(imagesRefused: boolean, isTooLong: boolean): string | null {
  if (imagesRefused) return IMAGES_NEED_VISION_MODEL;
  return isTooLong ? MESSAGE_TOO_LONG : null;
}

export function deriveComposerActions({
  attachmentCount,
  blockReason,
  hasActiveJob,
  isEditingMessage,
  isGeneratingFirstMessage,
  isReplyStarting,
  isSendingMessage,
  isUploadingAttachment,
  modelAcceptsImages,
  text,
}: ComposerActionsInput): ComposerActions {
  const messageLength = text.trim().length;
  const hasContent = messageLength > 0 || attachmentCount > 0;
  const isTooLong = messageLength > CHAT_TEXT_LIMITS.message;
  const imagesRefused = attachmentCount > 0 && !modelAcceptsImages;

  return {
    canAttachImages: modelAcceptsImages && !isSendingMessage,
    canSend:
      hasContent &&
      !imagesRefused &&
      !isTooLong &&
      !isUploadingAttachment &&
      !isReplyStarting &&
      !hasActiveJob &&
      !isGeneratingFirstMessage &&
      !isEditingMessage &&
      !blockReason,
    sendRefusal: describeSendRefusal(imagesRefused, isTooLong),
  };
}
