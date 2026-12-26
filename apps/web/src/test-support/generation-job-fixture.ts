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
  const number = String(order).padStart(2, '0');
  return {
    ...buildRunningJob(chatId, `00000000-0000-4000-8000-0000000000${number}`),
    createdAt: `2026-12-04T10:${number}:00.000Z`,
  };
}
