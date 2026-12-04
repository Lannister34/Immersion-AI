import type { ChatReplyPromptPreviewResponse } from '@immersion/contracts/generation';
import { type DataTag, type Query, queryOptions, type UnusedSkipTokenOptions } from '@tanstack/react-query';

import { previewChatReplyPrompt } from '../api/preview-chat-reply-prompt';

export const chatReplyPromptPreviewQueryRootKey = ['generation', 'chat-reply-preview'] as const;

export const chatReplyPromptPreviewQueryBaseKey = (chatId: string) =>
  [...chatReplyPromptPreviewQueryRootKey, chatId] as const;

type ChatReplyPromptPreviewQueryKey = readonly ['generation', 'chat-reply-preview', string, string];

type ChatReplyPromptPreviewQueryOptions = UnusedSkipTokenOptions<
  ChatReplyPromptPreviewResponse,
  Error,
  ChatReplyPromptPreviewResponse,
  ChatReplyPromptPreviewQueryKey
> & { queryKey: DataTag<ChatReplyPromptPreviewQueryKey, ChatReplyPromptPreviewResponse, Error> };

export const chatReplyPromptPreviewQueryKey = (
  chatId: string,
  draftUserMessage = '',
): ChatReplyPromptPreviewQueryKey => [...chatReplyPromptPreviewQueryBaseKey(chatId), draftUserMessage.trim()];

function keepPreviousEstimateUnlessDraftLess(
  previousData: ChatReplyPromptPreviewResponse | undefined,
  previousQuery:
    | Query<ChatReplyPromptPreviewResponse, Error, ChatReplyPromptPreviewResponse, ChatReplyPromptPreviewQueryKey>
    | undefined,
): ChatReplyPromptPreviewResponse | undefined {
  if (!previousQuery) {
    return undefined;
  }
  const [, , , draftUserMessage] = previousQuery.queryKey;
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
