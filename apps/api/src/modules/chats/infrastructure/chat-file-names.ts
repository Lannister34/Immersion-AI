import { ChatIdSchema } from '@immersion/contracts/chats';
import { isPlainFileName } from '@immersion/contracts/common';

const CHAT_FILE_EXTENSION = '.jsonl';
const CHAT_ATTACHMENTS_DIRECTORY_SUFFIX = '.files';

export function chatFileName(chatId: string): string {
  return `${chatId}${CHAT_FILE_EXTENSION}`;
}

export function chatAttachmentsDirectoryName(chatId: string): string {
  return `${chatId}${CHAT_ATTACHMENTS_DIRECTORY_SUFFIX}`;
}

export function isStorableChatId(chatId: string): boolean {
  return (
    ChatIdSchema.safeParse(chatId).success &&
    isPlainFileName(chatFileName(chatId)) &&
    isPlainFileName(chatAttachmentsDirectoryName(chatId))
  );
}

export function hasChatFileExtension(fileName: string): boolean {
  return fileName.toLowerCase().endsWith(CHAT_FILE_EXTENSION);
}

export function chatIdFromFileName(fileName: string): string | null {
  if (!fileName.endsWith(CHAT_FILE_EXTENSION)) return null;

  const chatId = fileName.slice(0, -CHAT_FILE_EXTENSION.length);
  return isStorableChatId(chatId) ? chatId : null;
}
