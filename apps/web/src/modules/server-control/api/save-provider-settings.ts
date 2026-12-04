import {
  type PatchProviderSettingsCommand,
  PatchProviderSettingsCommandSchema,
  type ProviderSettingsSnapshot,
  ProviderSettingsSnapshotSchema,
} from '@immersion/contracts/providers';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function saveProviderSettings(
  command: PatchProviderSettingsCommand,
  options?: ApiRequestOptions,
): Promise<ProviderSettingsSnapshot> {
  return apiClient.patch(
    '/api/providers/settings',
    command,
    PatchProviderSettingsCommandSchema,
    ProviderSettingsSnapshotSchema,
    options,
  );
}
