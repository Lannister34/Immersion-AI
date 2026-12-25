import {
  type GenerationJobEvent,
  GenerationJobEventSchema,
  GenerationJobIdSchema,
} from '@immersion/contracts/generation';

import { apiClient } from '../../../shared/api/app-api-client';
import { type InvalidGenerationJobEvent, parseGenerationJobEvent } from './parse-generation-job-event';

export interface GenerationJobStreamHandlers {
  onConnectionLost: () => void;
  onEvent: (event: GenerationJobEvent) => void;
  onInvalidEvent: (invalid: InvalidGenerationJobEvent) => void;
}

const EVENT_TYPES = GenerationJobEventSchema.options.map((option) => option.shape.type.value);

export function openGenerationJobStream(jobId: string, handlers: GenerationJobStreamHandlers): () => void {
  const parsedJobId = GenerationJobIdSchema.parse(jobId);
  const source = new EventSource(apiClient.url(`/api/generation/jobs/${encodeURIComponent(parsedJobId)}/events`));

  for (const type of EVENT_TYPES) {
    source.addEventListener(type, (message: MessageEvent) => {
      const parsed = parseGenerationJobEvent(type, String(message.data));

      if (parsed.ok) {
        handlers.onEvent(parsed.event);
      } else {
        handlers.onInvalidEvent(parsed.invalid);
      }
    });
  }
  source.onerror = () => {
    source.close();
    handlers.onConnectionLost();
  };

  return () => source.close();
}
