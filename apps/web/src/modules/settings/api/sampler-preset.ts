import {
  type CreateSamplerPresetCommand,
  CreateSamplerPresetCommandSchema,
  type DeleteSamplerPresetResponse,
  DeleteSamplerPresetResponseSchema,
  type SamplerPresetMutationResponse,
  SamplerPresetMutationResponseSchema,
  type SetActiveSamplerPresetCommand,
  SetActiveSamplerPresetCommandSchema,
  type SetActiveSamplerPresetResponse,
  SetActiveSamplerPresetResponseSchema,
  type UpdateSamplerPresetCommand,
  UpdateSamplerPresetCommandSchema,
} from '@immersion/contracts/settings';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function createSamplerPreset(
  command: CreateSamplerPresetCommand,
  options?: ApiRequestOptions,
): Promise<SamplerPresetMutationResponse> {
  return apiClient.post(
    '/api/settings/sampler/presets',
    command,
    CreateSamplerPresetCommandSchema,
    SamplerPresetMutationResponseSchema,
    options,
  );
}

export function updateSamplerPreset(
  presetId: string,
  command: UpdateSamplerPresetCommand,
  options?: ApiRequestOptions,
): Promise<SamplerPresetMutationResponse> {
  return apiClient.put(
    `/api/settings/sampler/presets/${encodeURIComponent(presetId)}`,
    command,
    UpdateSamplerPresetCommandSchema,
    SamplerPresetMutationResponseSchema,
    options,
  );
}

export function deleteSamplerPreset(
  presetId: string,
  options?: ApiRequestOptions,
): Promise<DeleteSamplerPresetResponse> {
  return apiClient.delete(
    `/api/settings/sampler/presets/${encodeURIComponent(presetId)}`,
    DeleteSamplerPresetResponseSchema,
    options,
  );
}

export function setActiveSamplerPreset(
  command: SetActiveSamplerPresetCommand,
  options?: ApiRequestOptions,
): Promise<SetActiveSamplerPresetResponse> {
  return apiClient.put(
    '/api/settings/sampler/active-preset',
    command,
    SetActiveSamplerPresetCommandSchema,
    SetActiveSamplerPresetResponseSchema,
    options,
  );
}
