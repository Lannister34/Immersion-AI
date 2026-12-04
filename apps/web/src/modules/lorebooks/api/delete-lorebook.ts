import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

export function deleteLorebook(lorebookId: string, options?: ApiRequestOptions): Promise<void> {
  return apiClient.deleteWithoutContent(`/api/lorebooks/${encodeURIComponent(lorebookId)}`, options);
}
