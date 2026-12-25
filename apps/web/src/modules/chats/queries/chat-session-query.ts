import { queryOptions } from '@tanstack/react-query';

import { getChatSession } from '../api/get-chat-session';

const CHAT_SESSION_SCOPE = ['chats', 'session'] as const;
const DERIVED_SEGMENT = 'derived';

export type ChatSessionDerivedQueryKey = readonly [
  ...typeof CHAT_SESSION_SCOPE,
  chatId: string,
  segment: typeof DERIVED_SEGMENT,
];

export function chatSessionQueryKey(chatId: string) {
  return [...CHAT_SESSION_SCOPE, chatId] as const;
}

export function chatSessionDerivedQueryKey(chatId: string): ChatSessionDerivedQueryKey {
  return [...chatSessionQueryKey(chatId), DERIVED_SEGMENT];
}

export function isChatSessionDerivedQueryKey([area, resource, , segment]: readonly unknown[]): boolean {
  return area === CHAT_SESSION_SCOPE[0] && resource === CHAT_SESSION_SCOPE[1] && segment === DERIVED_SEGMENT;
}

export function chatSessionQueryOptions(chatId: string) {
  return queryOptions({
    queryKey: chatSessionQueryKey(chatId),
    queryFn: ({ signal }) => getChatSession(chatId, { signal }),
  });
}
