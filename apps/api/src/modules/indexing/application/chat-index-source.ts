import type { ChatFileStatRecord, ChatIndexEntryRead } from '../../chats/index.js';

export interface ChatIndexSource {
  listChatFileStats(): Promise<ChatFileStatRecord[]>;
  readChatIndexEntry(chatId: string): Promise<ChatIndexEntryRead>;
}
