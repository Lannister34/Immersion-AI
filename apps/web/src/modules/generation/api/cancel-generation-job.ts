import { type GenerationJobResponse, GenerationJobResponseSchema } from '@immersion/contracts/generation';
import { z } from 'zod';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';
import { type CancelGenerationJobCommand, CancelGenerationJobCommandSchema } from './cancel-generation-job-command';

export function cancelGenerationJob(
  command: CancelGenerationJobCommand,
  options?: ApiRequestOptions,
): Promise<GenerationJobResponse> {
  const payload = CancelGenerationJobCommandSchema.parse(command);

  return apiClient.post(
    `/api/generation/jobs/${encodeURIComponent(payload.jobId)}/cancel`,
    {},
    z.object({}),
    GenerationJobResponseSchema,
    options,
  );
}
