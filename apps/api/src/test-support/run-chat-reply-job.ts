import {
  type GenerationJobDto,
  type GenerationJobStatus,
  type StartChatReplyGenerationCommandSchema,
  StartChatReplyGenerationJobResponseSchema,
} from '@immersion/contracts/generation';
import type { z } from 'zod';

import { waitForGenerationJob } from './generation-jobs.js';
import type { TestApi } from './test-api.js';

type RunningApi = Pick<TestApi, 'app' | 'dependencies'>;

async function runJob(
  api: RunningApi,
  url: string,
  payload: object,
  status: GenerationJobStatus,
): Promise<GenerationJobDto> {
  const response = await api.app.inject({ method: 'POST', payload, url });

  if (response.statusCode !== 202) {
    throw new Error(`The api started no reply job: ${response.statusCode} ${response.body}`);
  }

  const { job } = StartChatReplyGenerationJobResponseSchema.parse(response.json());

  return waitForGenerationJob(api, job.id, status);
}

export function runChatReplyJob(
  api: RunningApi,
  command: z.input<typeof StartChatReplyGenerationCommandSchema>,
  status: GenerationJobStatus = 'completed',
): Promise<GenerationJobDto> {
  return runJob(api, '/api/generation/chat-reply-jobs', command, status);
}

export function runChatReplyRegenerationJob(
  api: RunningApi,
  chatId: string,
  status: GenerationJobStatus = 'completed',
): Promise<GenerationJobDto> {
  return runJob(api, '/api/generation/chat-reply-jobs/regenerate', { chatId }, status);
}
