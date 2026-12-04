import { type LorebookDetailResponse, LorebookDetailResponseSchema } from '@immersion/contracts/lorebooks';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function getLorebook(lorebookId: string, options?: ApiRequestOptions): Promise<LorebookDetailResponse> {
  return apiClient.get(`/api/lorebooks/${encodeURIComponent(lorebookId)}`, LorebookDetailResponseSchema, options);
}
