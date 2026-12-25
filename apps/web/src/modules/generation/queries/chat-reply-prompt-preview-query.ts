import type { ChatReplyPromptPreviewResponse } from '@immersion/contracts/generation';
import { type DataTag, type Query, queryOptions, type UnusedSkipTokenOptions } from '@tanstack/react-query';

import { chatSessionDerivedQueryKey } from '../../chats/data';
import { previewChatReplyPrompt } from '../api/preview-chat-reply-prompt';

type ChatReplyPromptPreviewQueryKey = readonly [
  ...ReturnType<typeof chatSessionDerivedQueryKey>,
  'reply-preview',
  draftUserMessage: string,
];

type ChatReplyPromptPreviewQueryOptions = UnusedSkipTokenOptions<
  ChatReplyPromptPreviewResponse,
  Error,
  ChatReplyPromptPreviewResponse,
  ChatReplyPromptPreviewQueryKey
> & { queryKey: DataTag<ChatReplyPromptPreviewQueryKey, ChatReplyPromptPreviewResponse, Error> };

function chatReplyPromptPreviewQueryKey(chatId: string, draftUserMessage: string): ChatReplyPromptPreviewQueryKey {
  return [...chatSessionDerivedQueryKey(chatId), 'reply-preview', draftUserMessage];
}

function keepPreviousEstimateUnlessDraftLess(
  previousData: ChatReplyPromptPreviewResponse | undefined,
  previousQuery:
    | Query<ChatReplyPromptPreviewResponse, Error, ChatReplyPromptPreviewResponse, ChatReplyPromptPreviewQueryKey>
    | undefined,
): ChatReplyPromptPreviewResponse | undefined {
  if (!previousQuery) {
    return undefined;
  }
  const [, , , , , draftUserMessage] = previousQuery.queryKey;
  return draftUserMessage === '' ? undefined : previousData;
}

export function chatReplyPromptPreviewQueryOptions(
  chatId: string,
  draftUserMessage = '',
): ChatReplyPromptPreviewQueryOptions {
  const normalizedDraftUserMessage = draftUserMessage.trim();

  return queryOptions<
    ChatReplyPromptPreviewResponse,
    Error,
    ChatReplyPromptPreviewResponse,
    ChatReplyPromptPreviewQueryKey
  >({
    queryKey: chatReplyPromptPreviewQueryKey(chatId, normalizedDraftUserMessage),
    queryFn: ({ signal }) =>
      previewChatReplyPrompt(
        {
          chatId,
          ...(normalizedDraftUserMessage ? { draftUserMessage: normalizedDraftUserMessage } : {}),
        },
        { signal },
      ),
    gcTime: 30_000,
    placeholderData: keepPreviousEstimateUnlessDraftLess,
  });
}
