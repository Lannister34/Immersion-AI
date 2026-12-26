import type { ChatSessionDto } from '@immersion/contracts/chats';
import type {
  GenerationJobDto,
  ListGenerationJobsResponse,
  StartChatReplyGenerationJobResponse,
} from '@immersion/contracts/generation';
import type { QueryClient } from '@tanstack/react-query';

import { applyChatSessionSnapshot, invalidateChatTranscript, readCachedChatSession } from '../../chats/data';
import type { ChatReplyJobRequest } from '../api/chat-reply-job-request';
import { isActiveGenerationJob, upsertGenerationJob } from '../view-models/generation-job-state';
import { chatGenerationJobsQueryKey } from './generation-jobs-query';

export interface StartedChatReplyJob {
  kind: ChatReplyJobRequest['kind'];
  response: StartChatReplyGenerationJobResponse;
  sentFrom: ChatSessionDto | undefined;
}

export interface ChatReplyJobSettlement {
  sessionApplied: boolean;
}

export function writeChatReplyJob(queryClient: QueryClient, job: GenerationJobDto): void {
  queryClient.setQueryData<ListGenerationJobsResponse>(chatGenerationJobsQueryKey(job.chatId), (current) => ({
    items: upsertGenerationJob(current?.items ?? [], job),
  }));
}

export function applyChatReplyJobStarted(
  queryClient: QueryClient,
  { kind, response, sentFrom }: StartedChatReplyJob,
): void {
  writeChatReplyJob(queryClient, response.job);
  const isSessionAsStored = kind !== 'regenerate';
  if (isSessionAsStored) {
    applyChatSessionSnapshot(queryClient, response.session, sentFrom);
  }
}

export function applyChatReplySaved(queryClient: QueryClient, session: ChatSessionDto): void {
  const cached = readCachedChatSession(queryClient, session.chat.id);
  const isOlderThanCached = cached !== undefined && cached.chat.updatedAt > session.chat.updatedAt;
  if (isOlderThanCached) {
    void invalidateChatTranscript(queryClient, session.chat.id);
    return;
  }
  applyChatSessionSnapshot(queryClient, session, cached);
}

export function applyChatReplyJobSettled(
  queryClient: QueryClient,
  job: GenerationJobDto,
  { sessionApplied }: ChatReplyJobSettlement,
): void {
  writeChatReplyJob(queryClient, job);
  if (!sessionApplied) {
    void invalidateChatTranscript(queryClient, job.chatId);
  }
}

export function settleUnreportedChatReplyJob(queryClient: QueryClient, chatId: string, jobId: string): void {
  const jobs = queryClient.getQueryData<ListGenerationJobsResponse>(chatGenerationJobsQueryKey(chatId));
  if (!jobs?.items.some((job) => job.id === jobId && isActiveGenerationJob(job))) {
    void invalidateChatTranscript(queryClient, chatId);
  }
}
