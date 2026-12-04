import {
  type UpdateSettingsProfileCommand,
  UpdateSettingsProfileCommandSchema,
  type UpdateSettingsProfileResponse,
  UpdateSettingsProfileResponseSchema,
} from '@immersion/contracts/settings';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function updateSettingsProfile(
  command: UpdateSettingsProfileCommand,
  options?: ApiRequestOptions,
): Promise<UpdateSettingsProfileResponse> {
  return apiClient.put(
    '/api/settings/profile',
    command,
    UpdateSettingsProfileCommandSchema,
    UpdateSettingsProfileResponseSchema,
    options,
  );
}
