import type { ChatSessionDto } from '@immersion/contracts/chats';
import type { GenerationJobDto, GenerationJobEvent, ListGenerationJobsResponse } from '@immersion/contracts/generation';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { nextPollDelay } from '../../../shared/api/poll-backoff';
import { chatListQueryKey } from '../../chats/queries/chat-list-query';
import { chatSessionQueryKey } from '../../chats/queries/chat-session-query';
import { openGenerationJobStream } from '../api/generation-job-stream';
import type { InvalidGenerationJobEvent } from '../api/parse-generation-job-event';
import { isActiveGenerationJob, upsertGenerationJob } from '../view-models/generation-job-state';
import { chatReplyPromptPreviewQueryBaseKey } from './chat-reply-prompt-preview-query';
import { chatGenerationJobsQueryKey } from './generation-jobs-query';
import type { StreamedReplyStore } from './streamed-reply-store';

const RECONNECT_BASE_DELAY_MS = 1_000;

export interface GenerationJobConnection {
  isLost: boolean;
}

export function useGenerationJobEvents(
  chatId: string,
  jobId: string | undefined,
  streamedReplyStore: StreamedReplyStore,
): GenerationJobConnection {
  const queryClient = useQueryClient();
  const [lostJobId, setLostJobId] = useState<string | null>(null);

  useEffect(() => {
    if (!jobId) {
      return;
    }

    const jobsKey = chatGenerationJobsQueryKey(chatId);
    let closeStream: (() => void) | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let failedConnectionsInRow = 0;
    let hasSeenJobEnd = false;

    const refreshTranscript = () => {
      void queryClient.invalidateQueries({ queryKey: chatListQueryKey });
      void queryClient.invalidateQueries({ queryKey: chatSessionQueryKey(chatId) });
    };
    const refreshPromptPreview = () => {
      void queryClient.invalidateQueries({ queryKey: chatReplyPromptPreviewQueryBaseKey(chatId) });
    };
    const isStillActive = () =>
      queryClient
        .getQueryData<ListGenerationJobsResponse>(jobsKey)
        ?.items.some((job) => job.id === jobId && isActiveGenerationJob(job)) ?? false;
    const updateJobCache = (job: GenerationJobDto) => {
      queryClient.setQueryData<ListGenerationJobsResponse>(jobsKey, (current) => ({
        items: upsertGenerationJob(current?.items ?? [], job),
      }));

      if (!isActiveGenerationJob(job)) {
        hasSeenJobEnd = true;
        streamedReplyStore.dispatch({ jobId: job.id, type: 'finished' });
        refreshTranscript();
      }
    };
    const handleEvent = (event: GenerationJobEvent) => {
      failedConnectionsInRow = 0;
      setLostJobId(null);

      if (event.type === 'chat.reply.delta') {
        streamedReplyStore.dispatch({
          channel: event.channel,
          delta: event.delta,
          jobId: event.job.id,
          type: 'delta',
        });
        return;
      }

      updateJobCache(event.job);
      if (event.type === 'chat.session.updated') {
        streamedReplyStore.dispatch({ jobId: event.job.id, type: 'finished' });
        queryClient.setQueryData<ChatSessionDto>(chatSessionQueryKey(chatId), event.session);
        refreshPromptPreview();
      }
    };
    const reportInvalidEvent = ({ reason, type }: InvalidGenerationJobEvent) => {
      console.warn(`Skipped a malformed ${type} event of generation job ${jobId}: ${reason}.`);
    };
    const connect = () => {
      closeStream = openGenerationJobStream(jobId, {
        onConnectionLost: () => {
          setLostJobId(jobId);
          void queryClient.invalidateQueries({ queryKey: jobsKey });
          reconnectTimer = setTimeout(connect, nextPollDelay(failedConnectionsInRow, RECONNECT_BASE_DELAY_MS));
          failedConnectionsInRow += 1;
        },
        onEvent: handleEvent,
        onInvalidEvent: reportInvalidEvent,
      });
    };

    streamedReplyStore.dispatch({ jobId, type: 'opened' });
    connect();

    return () => {
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
      }
      closeStream?.();
      if (!hasSeenJobEnd && !isStillActive()) {
        refreshTranscript();
        refreshPromptPreview();
      }
    };
  }, [chatId, jobId, queryClient, streamedReplyStore]);

  return { isLost: jobId !== undefined && lostJobId === jobId };
}
