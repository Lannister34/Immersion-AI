import {
  type ModelBindingMutationResponse,
  ModelBindingMutationResponseSchema,
  type UpsertModelBindingCommand,
  UpsertModelBindingCommandSchema,
} from '@immersion/contracts/settings';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function upsertModelBinding(
  modelName: string,
  command: UpsertModelBindingCommand,
  options?: ApiRequestOptions,
): Promise<ModelBindingMutationResponse> {
  return apiClient.put(
    `/api/settings/sampler/bindings/${encodeURIComponent(modelName)}`,
    command,
    UpsertModelBindingCommandSchema,
    ModelBindingMutationResponseSchema,
    options,
  );
}

export function deleteModelBinding(
  modelName: string,
  options?: ApiRequestOptions,
): Promise<ModelBindingMutationResponse> {
  return apiClient.delete(
    `/api/settings/sampler/bindings/${encodeURIComponent(modelName)}`,
    ModelBindingMutationResponseSchema,
    options,
  );
}
