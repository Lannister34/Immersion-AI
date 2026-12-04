import type { ChatMessageDto, ChatWorldNotesDto } from '@immersion/contracts/chats';
import type { WorldNotesUpdateStatusDto } from '@immersion/contracts/generation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import {
  chatReplyPromptPreviewQueryBaseKey,
  refreshWorldNotes,
  worldNotesUpdateStatusQueryBaseKey,
  worldNotesUpdateStatusQueryOptions,
} from '../../generation';
import { chatSessionQueryKey } from './chat-session-query';

export interface WorldNotesUpdates {
  isRefreshing: boolean;
  refresh: () => void;
  refreshError: unknown;
  status: WorldNotesUpdateStatusDto | null;
}

export function useWorldNotesUpdates(
  chatId: string,
  notes: ChatWorldNotesDto,
  messages: readonly ChatMessageDto[],
): WorldNotesUpdates {
  const queryClient = useQueryClient();
  const statusQuery = useQuery({
    ...worldNotesUpdateStatusQueryOptions(chatId, {
      behindTranscript: notes.behindTranscript,
      lastMessageLength: messages.at(-1)?.content.length ?? 0,
      messageCount: messages.length,
    }),
    enabled: notes.enabled,
  });
  const status = notes.enabled ? (statusQuery.data?.status ?? null) : null;
  const finishedAt = status === null ? undefined : status.finishedAt;
  const seenFinishedAt = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (finishedAt === undefined) return;
    const previous = seenFinishedAt.current;
    seenFinishedAt.current = finishedAt;
    if (previous === undefined || finishedAt === null || finishedAt === previous) return;
    void queryClient.invalidateQueries({ queryKey: chatSessionQueryKey(chatId) });
    void queryClient.invalidateQueries({ queryKey: chatReplyPromptPreviewQueryBaseKey(chatId) });
  }, [chatId, finishedAt, queryClient]);

  const refreshMutation = useMutation({
    mutationFn: () => refreshWorldNotes(chatId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: worldNotesUpdateStatusQueryBaseKey(chatId) }),
  });

  return {
    isRefreshing: refreshMutation.isPending,
    refresh: () => {
      refreshMutation.reset();
      refreshMutation.mutate();
    },
    refreshError: refreshMutation.error,
    status,
  };
}
