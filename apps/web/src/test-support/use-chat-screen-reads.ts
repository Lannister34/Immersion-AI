import type { ChatListResponse, ChatSessionDto } from '@immersion/contracts/chats';
import type { ChatReplyPromptPreviewResponse } from '@immersion/contracts/generation';
import { type QueryKey, type UseQueryOptions, useQuery } from '@tanstack/react-query';

export interface ChatScreenReadOptions<
  ListKey extends QueryKey,
  PreviewKey extends QueryKey,
  SessionKey extends QueryKey,
> {
  list: UseQueryOptions<ChatListResponse, Error, ChatListResponse, ListKey>;
  preview: UseQueryOptions<ChatReplyPromptPreviewResponse, Error, ChatReplyPromptPreviewResponse, PreviewKey>;
  session: UseQueryOptions<ChatSessionDto, Error, ChatSessionDto, SessionKey>;
}

export interface ChatScreenReads {
  isLoaded: boolean;
  messages: string[] | undefined;
}

export function useChatScreenReads<ListKey extends QueryKey, PreviewKey extends QueryKey, SessionKey extends QueryKey>(
  reads: ChatScreenReadOptions<ListKey, PreviewKey, SessionKey>,
): ChatScreenReads {
  const session = useQuery(reads.session);
  const list = useQuery(reads.list);
  const preview = useQuery(reads.preview);

  return {
    isLoaded: session.isSuccess && list.isSuccess && preview.isSuccess,
    messages: session.data?.messages.map((message) => message.content),
  };
}
