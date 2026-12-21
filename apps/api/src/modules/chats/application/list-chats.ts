import { type ChatListResponse, ChatListResponseSchema } from '@immersion/contracts/chats';

import type { ChatSearchQuery } from './chat-search-query.js';
import { toChatSummaryDto } from './chat-session-response.js';
import type { ChatListIndexPort } from './chats-ports.js';

export interface ListChatsDependencies {
  readonly chatIndex: ChatListIndexPort;
}

export async function listChats(
  input: ChatSearchQuery,
  { chatIndex }: ListChatsDependencies,
): Promise<ChatListResponse> {
  const summaries = await chatIndex.listChatSummaries(input.searchText ? { searchText: input.searchText } : {});

  return ChatListResponseSchema.parse({
    items: summaries.map(toChatSummaryDto),
  });
}
