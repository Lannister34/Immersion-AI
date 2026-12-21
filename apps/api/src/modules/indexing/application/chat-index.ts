import type { ChatSearchQuery, ChatSummaryRecord } from '../../chats/index.js';

export interface CharacterChatStatsRecord {
  chatCount: number;
  lastChatAt: string | null;
}

export interface ChatIndex {
  listChatSummaries(options?: ChatSearchQuery): Promise<ChatSummaryRecord[]>;
  getCharacterChatStats(): Promise<ReadonlyMap<string, CharacterChatStatsRecord>>;
}
