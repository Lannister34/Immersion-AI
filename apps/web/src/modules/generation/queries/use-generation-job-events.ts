import type { ChatSessionDto } from '@immersion/contracts/chats';
import type { GenerationJobDto, ListGenerationJobsResponse, ReplyChannel } from '@immersion/contracts/generation';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { nextPollDelay } from '../../../shared/api/poll-backoff';
import { chatListQueryKey } from '../../chats/queries/chat-list-query';
import { chatSessionQueryKey } from '../../chats/queries/chat-session-query';
import { openGenerationJobEventSource, parseGenerationJobEvent } from '../api/watch-generation-job';
import { isActiveGenerationJob, upsertGenerationJob } from '../view-models/generation-job-state';
import { chatReplyPromptPreviewQueryBaseKey } from './chat-reply-prompt-preview-query';
import { chatGenerationJobsQueryKey } from './generation-jobs-query';

const RECONNECT_BASE_DELAY_MS = 1_000;

export interface GenerationJobEventHandlers {
  onReplyDelta?: (delta: string, channel: ReplyChannel) => void;
  onReplyFinished?: () => void;
}

export function useGenerationJobEvents(
  chatId: string,
  jobId: string | undefined,
  handlers: GenerationJobEventHandlers = {},
): void {
  const queryClient = useQueryClient();
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    if (!jobId) {
      return;
    }

    let eventSource: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let failedConnectionsInRow = 0;
    const updateJobCache = (job: GenerationJobDto) => {
      queryClient.setQueryData<ListGenerationJobsResponse>(chatGenerationJobsQueryKey(chatId), (current) => ({
        items: upsertGenerationJob(current?.items ?? [], job),
      }));

      if (!isActiveGenerationJob(job)) {
        handlersRef.current.onReplyFinished?.();
        void queryClient.invalidateQueries({
          queryKey: chatListQueryKey,
        });
        void queryClient.invalidateQueries({
          queryKey: chatSessionQueryKey(chatId),
        });
      }
    };
    const handleJobEvent = (message: MessageEvent) => {
      const event = parseGenerationJobEvent(message);

      failedConnectionsInRow = 0;

      updateJobCache(event.job);
    };
    const handleDeltaEvent = (message: MessageEvent) => {
      const event = parseGenerationJobEvent(message);

      if (event.type === 'chat.reply.delta') {
        handlersRef.current.onReplyDelta?.(event.delta, event.channel);
      }
    };
    const handleSessionEvent = (message: MessageEvent) => {
      const event = parseGenerationJobEvent(message);

      updateJobCache(event.job);
      if (event.type === 'chat.session.updated') {
        handlersRef.current.onReplyFinished?.();
        queryClient.setQueryData<ChatSessionDto>(chatSessionQueryKey(chatId), event.session);
        void queryClient.invalidateQueries({
          queryKey: chatReplyPromptPreviewQueryBaseKey(chatId),
        });
      }
    };

    const connect = () => {
      const source = openGenerationJobEventSource(jobId);

      source.addEventListener('chat.reply.delta', handleDeltaEvent);
      source.addEventListener('generation.job.snapshot', handleJobEvent);
      source.addEventListener('generation.job.updated', handleJobEvent);
      source.addEventListener('chat.session.updated', handleSessionEvent);
      source.onerror = () => {
        source.close();
        void queryClient.invalidateQueries({
          queryKey: chatGenerationJobsQueryKey(chatId),
        });
        reconnectTimer = setTimeout(connect, nextPollDelay(failedConnectionsInRow, RECONNECT_BASE_DELAY_MS));
        failedConnectionsInRow += 1;
      };
      eventSource = source;
    };

    connect();

    return () => {
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
      }
      eventSource?.close();
    };
  }, [chatId, jobId, queryClient]);
}
