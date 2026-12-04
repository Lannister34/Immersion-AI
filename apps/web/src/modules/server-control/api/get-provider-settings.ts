import { type ProviderSettingsSnapshot, ProviderSettingsSnapshotSchema } from '@immersion/contracts/providers';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function getProviderSettings(options?: ApiRequestOptions): Promise<ProviderSettingsSnapshot> {
  return apiClient.get('/api/providers/settings', ProviderSettingsSnapshotSchema, options);
}
