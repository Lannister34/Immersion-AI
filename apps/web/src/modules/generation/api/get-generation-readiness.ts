import { type GenerationReadinessResponse, GenerationReadinessResponseSchema } from '@immersion/contracts/generation';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function getGenerationReadiness(options?: ApiRequestOptions): Promise<GenerationReadinessResponse> {
  return apiClient.get('/api/generation/readiness', GenerationReadinessResponseSchema, options);
}
