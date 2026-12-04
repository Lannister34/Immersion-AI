import {
  type GenerationJobEvent,
  GenerationJobEventSchema,
  GenerationJobIdSchema,
} from '@immersion/contracts/generation';

import { apiClient } from '../../../shared/api/app-api-client';

export function openGenerationJobEventSource(jobId: string): EventSource {
  const parsedJobId = GenerationJobIdSchema.parse(jobId);

  return new EventSource(apiClient.url(`/api/generation/jobs/${encodeURIComponent(parsedJobId)}/events`));
}

export function parseGenerationJobEvent(message: MessageEvent): GenerationJobEvent {
  return GenerationJobEventSchema.parse(JSON.parse(String(message.data)));
}
