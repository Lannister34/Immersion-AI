import { ChatIdSchema } from '@immersion/contracts/chats';
import { type ListGenerationJobsResponse, ListGenerationJobsResponseSchema } from '@immersion/contracts/generation';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

interface ListGenerationJobsQuery {
  chatId?: string;
}

export function listGenerationJobs(
  query: ListGenerationJobsQuery = {},
  options?: ApiRequestOptions,
): Promise<ListGenerationJobsResponse> {
  const searchParams = new URLSearchParams();

  if (query.chatId) {
    searchParams.set('chatId', ChatIdSchema.parse(query.chatId));
  }

  const queryString = searchParams.toString();

  return apiClient.get(
    `/api/generation/jobs${queryString ? `?${queryString}` : ''}`,
    ListGenerationJobsResponseSchema,
    options,
  );
}
