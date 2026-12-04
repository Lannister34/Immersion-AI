import { type LorebookListResponse, LorebookListResponseSchema } from '@immersion/contracts/lorebooks';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function listLorebooks(options?: ApiRequestOptions): Promise<LorebookListResponse> {
  return apiClient.get('/api/lorebooks', LorebookListResponseSchema, options);
}
