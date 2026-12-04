import { QueryClient } from '@tanstack/react-query';

import { shouldRetryRequest } from '../shared/api/request-retry';

export function createAppQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      mutations: {
        retry: false,
      },
      queries: {
        retry: shouldRetryRequest,
        staleTime: 30_000,
      },
    },
  });
}
