import { type SettingsOverviewResponse, SettingsOverviewResponseSchema } from '@immersion/contracts/settings';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function getSettingsOverview(options?: ApiRequestOptions): Promise<SettingsOverviewResponse> {
  return apiClient.get('/api/settings/overview', SettingsOverviewResponseSchema, options);
}
