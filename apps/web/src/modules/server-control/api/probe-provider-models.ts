import {
  type ProviderConnectionResponse,
  ProviderConnectionResponseSchema,
  type ProviderModelsProbeCommand,
  ProviderModelsProbeCommandSchema,
} from '@immersion/contracts/providers';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function probeProviderModels(
  command: ProviderModelsProbeCommand,
  options?: ApiRequestOptions,
): Promise<ProviderConnectionResponse> {
  return apiClient.post(
    '/api/providers/models',
    command,
    ProviderModelsProbeCommandSchema,
    ProviderConnectionResponseSchema,
    options,
  );
}
