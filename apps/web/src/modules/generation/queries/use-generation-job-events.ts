import type { GenerationJobEvent } from '@immersion/contracts/generation';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { nextPollDelay } from '../../../shared/api/poll-backoff';
import { openGenerationJobStream } from '../api/generation-job-stream';
import type { InvalidGenerationJobEvent } from '../api/parse-generation-job-event';
import { isActiveGenerationJob } from '../view-models/generation-job-state';
import {
  applyChatReplyJobSettled,
  applyChatReplySaved,
  settleUnreportedChatReplyJob,
  writeChatReplyJob,
} from './chat-reply-job-cache';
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

    let closeStream: (() => void) | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let failedConnectionsInRow = 0;
    let hasSeenJobEnd = false;
    let sessionApplied = false;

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

      if (event.type === 'chat.session.updated') {
        applyChatReplySaved(queryClient, event.session);
        sessionApplied = true;
      }
      if (isActiveGenerationJob(event.job)) {
        writeChatReplyJob(queryClient, event.job);
        return;
      }
      hasSeenJobEnd = true;
      streamedReplyStore.dispatch({ jobId: event.job.id, type: 'finished' });
      applyChatReplyJobSettled(queryClient, event.job, { sessionApplied });
    };
    const reportInvalidEvent = ({ reason, type }: InvalidGenerationJobEvent) => {
      console.warn(`Skipped a malformed ${type} event of generation job ${jobId}: ${reason}.`);
    };
    const connect = () => {
      closeStream = openGenerationJobStream(jobId, {
        onConnectionLost: () => {
          setLostJobId(jobId);
          void queryClient.invalidateQueries({ queryKey: chatGenerationJobsQueryKey(chatId) });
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
      if (!hasSeenJobEnd) {
        settleUnreportedChatReplyJob(queryClient, chatId, jobId);
      }
    };
  }, [chatId, jobId, queryClient, streamedReplyStore]);

  return { isLost: jobId !== undefined && lostJobId === jobId };
}
