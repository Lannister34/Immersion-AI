import type { GenerationJobDto } from '@immersion/contracts/generation';

export function buildRunningJob(chatId: string, jobId: string): GenerationJobDto {
  return {
    chatId,
    completedAt: null,
    createdAt: '2026-12-04T10:00:00.000Z',
    error: null,
    id: jobId,
    kind: 'chat_reply',
    startedAt: '2026-12-04T10:00:00.000Z',
    status: 'running',
    updatedAt: '2026-12-04T10:00:01.000Z',
  };
}

export function buildReplyJob(chatId: string, order: number): GenerationJobDto {
  return {
    ...buildRunningJob(chatId, `00000000-0000-4000-8000-00000000000${order}`),
    createdAt: `2026-12-04T10:0${order}:00.000Z`,
  };
}
