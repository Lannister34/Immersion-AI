import type { ChatSessionDto } from '@immersion/contracts/chats';
import type { GenerationJobDto } from '@immersion/contracts/generation';
import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { appendOptimisticUserMessage, useOptimisticChatSessionMutation } from '../../chats/data';
import { cancelGenerationJob } from '../api/cancel-generation-job';
import type { CancelGenerationJobCommand } from '../api/cancel-generation-job-command';
import type { ChatReplyJobRequest } from '../api/chat-reply-job-request';
import { sendChatReplyJobRequest } from '../api/send-chat-reply-job-request';
import { getLatestGenerationJob, isActiveGenerationJob } from '../view-models/generation-job-state';
import { applyChatReplyJobSettled, applyChatReplyJobStarted, writeChatReplyJob } from './chat-reply-job-cache';
import { chatGenerationJobsQueryKey, chatGenerationJobsQueryOptions } from './generation-jobs-query';
import { generationReadinessQueryKey } from './generation-readiness-query';
import { createStreamedReplyStore } from './streamed-reply-store';
import { useGenerationJobEvents } from './use-generation-job-events';
import { useStreamedReply } from './use-streamed-reply';

export interface ChatReplyGeneration {
  activeJob: GenerationJobDto | undefined;
  cancel: () => void;
  error: Error | null;
  isPending: boolean;
  isSendingMessage: boolean;
  isStreamLost: boolean;
  latestJob: GenerationJobDto | undefined;
  request: (request: ChatReplyJobRequest) => Promise<void>;
  streamedReasoning: string;
  streamedReply: string;
}

function createOptimisticMessageId(): string {
  return `optimistic:${
    typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now()}:${Math.random()}`
  }`;
}

function showSentMessage(session: ChatSessionDto, request: ChatReplyJobRequest): ChatSessionDto {
  if (request.kind !== 'reply') {
    return session;
  }
  return appendOptimisticUserMessage(session, {
    attachments: [...request.attachments],
    content: request.message,
    createdAt: new Date().toISOString(),
    id: createOptimisticMessageId(),
  });
}

function refreshJobsAndReadiness(queryClient: QueryClient, chatId: string): void {
  void queryClient.invalidateQueries({ queryKey: chatGenerationJobsQueryKey(chatId) });
  void queryClient.invalidateQueries({ queryKey: generationReadinessQueryKey });
}

export function useChatReplyGeneration(chatId: string): ChatReplyGeneration {
  const queryClient = useQueryClient();
  const [streamedReplyStore] = useState(createStreamedReplyStore);
  const generationJobsQuery = useQuery(chatGenerationJobsQueryOptions(chatId));
  const activeJob = generationJobsQuery.data?.items.find(isActiveGenerationJob);

  const streamed = useStreamedReply(streamedReplyStore, activeJob?.id);
  const connection = useGenerationJobEvents(chatId, activeJob?.id, streamedReplyStore);

  const startMutation = useOptimisticChatSessionMutation({
    applyOptimistic: showSentMessage,
    applyResponse: (client, response, sentFrom, { kind }) =>
      applyChatReplyJobStarted(client, { kind, response, sentFrom }),
    chatId,
    mutationFn: (request: ChatReplyJobRequest) => sendChatReplyJobRequest(chatId, request),
    mutationKey: ['generation', 'reply-job', 'start', chatId],
    refreshAfterFailure: (client) => refreshJobsAndReadiness(client, chatId),
  });
  const cancelMutation = useMutation({
    mutationFn: (command: CancelGenerationJobCommand) => cancelGenerationJob(command),
    mutationKey: ['generation', 'reply-job', 'cancel', chatId],
    onSuccess: ({ job }) => {
      if (job.status === 'completed') {
        applyChatReplyJobSettled(queryClient, job, { sessionApplied: false });
      } else {
        writeChatReplyJob(queryClient, job);
      }
    },
  });
  const cancelError = cancelMutation.variables?.jobId === activeJob?.id ? cancelMutation.error : null;

  return {
    activeJob,
    cancel: () => {
      if (activeJob) {
        cancelMutation.mutate({ jobId: activeJob.id });
      }
    },
    error: cancelError ?? startMutation.error,
    isPending: startMutation.isPending || cancelMutation.isPending || activeJob !== undefined,
    isSendingMessage: startMutation.isPending && startMutation.variables.kind === 'reply',
    isStreamLost: connection.isLost,
    latestJob: getLatestGenerationJob(generationJobsQuery.data?.items),
    request: async (request) => {
      await startMutation.mutateAsync(request);
    },
    streamedReasoning: streamed.reasoning,
    streamedReply: streamed.reply,
  };
}
