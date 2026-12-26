import type { ChatSessionDto, ChatSummaryDto } from '@immersion/contracts/chats';
import type { QueryClient } from '@tanstack/react-query';

import { getChatSession } from '../api/get-chat-session';
import { chatListQueryKey } from './chat-list-query';
import { chatSessionDerivedQueryKey, chatSessionQueryKey, isChatSessionDerivedQueryKey } from './chat-session-query';

export function readCachedChatSession(queryClient: QueryClient, chatId: string): ChatSessionDto | undefined {
  return queryClient.getQueryData<ChatSessionDto>(chatSessionQueryKey(chatId));
}

export function readCachedChatSessionVersion(queryClient: QueryClient, chatId: string): number {
  return queryClient.getQueryState(chatSessionQueryKey(chatId))?.dataUpdateCount ?? 0;
}

export function invalidateChatSessionDerivedQueries(queryClient: QueryClient, chatId?: string): Promise<void> {
  return queryClient.invalidateQueries(
    chatId === undefined
      ? { predicate: ({ queryKey }) => isChatSessionDerivedQueryKey(queryKey) }
      : { queryKey: chatSessionDerivedQueryKey(chatId) },
  );
}

export async function invalidateChatTranscript(queryClient: QueryClient, chatId: string): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: chatSessionQueryKey(chatId) }),
    queryClient.invalidateQueries({ queryKey: chatListQueryKey }),
  ]);
}

function settleWrittenSession(
  queryClient: QueryClient,
  chatId: string,
  sentFrom: ChatSessionDto | undefined,
  next: ChatSessionDto | undefined,
): boolean {
  const queryKey = chatSessionQueryKey(chatId);
  if (readCachedChatSession(queryClient, chatId) !== sentFrom) {
    return false;
  }
  queryClient.setQueryData<ChatSessionDto>(queryKey, next);
  return queryClient.isFetching({ exact: true, queryKey }) === 0;
}

export function applyChatSessionSnapshot(
  queryClient: QueryClient,
  session: ChatSessionDto,
  sentFrom: ChatSessionDto | undefined,
): void {
  const chatId = session.chat.id;
  if (!settleWrittenSession(queryClient, chatId, sentFrom, session)) {
    void invalidateChatTranscript(queryClient, chatId);
    return;
  }
  void queryClient.invalidateQueries({ queryKey: chatListQueryKey });
  void invalidateChatSessionDerivedQueries(queryClient, chatId);
}

export function applyChatSummary(
  queryClient: QueryClient,
  chat: ChatSummaryDto,
  sentFrom: ChatSessionDto | undefined,
): void {
  if (!settleWrittenSession(queryClient, chat.id, sentFrom, sentFrom && { ...sentFrom, chat })) {
    void invalidateChatTranscript(queryClient, chat.id);
    return;
  }
  void queryClient.invalidateQueries({ queryKey: chatListQueryKey });
}

export async function rereadChatSession(queryClient: QueryClient, chatId: string): Promise<boolean> {
  const queryKey = chatSessionQueryKey(chatId);
  const cached = readCachedChatSession(queryClient, chatId);
  if (cached === undefined) {
    await invalidateChatTranscript(queryClient, chatId);
    return false;
  }

  void queryClient.invalidateQueries({ queryKey: chatListQueryKey });
  void invalidateChatSessionDerivedQueries(queryClient, chatId);
  await queryClient.cancelQueries({ exact: true, queryKey });
  await queryClient.invalidateQueries({ exact: true, queryKey, refetchType: 'none' });
  const session = await getChatSession(chatId).catch(() => null);
  if (session === null || readCachedChatSession(queryClient, chatId) !== cached) {
    return false;
  }
  queryClient.setQueryData<ChatSessionDto>(queryKey, session);
  return true;
}
