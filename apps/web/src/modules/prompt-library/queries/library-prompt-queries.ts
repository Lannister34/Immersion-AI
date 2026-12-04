import type { LibraryPromptDetailResponse, LibraryPromptListResponse } from '@immersion/contracts/prompt-library';
import type { QueryFunctionContext } from '@tanstack/react-query';

import { getLibraryPrompt, listLibraryPrompts } from '../api/library-prompt-requests';
import { isLibraryPromptMissing } from '../lib/library-prompt-errors';

const MAX_RETRIES = 1;

export const libraryPromptListQueryKey = ['prompt-library', 'list'] as const;

export function libraryPromptDetailQueryKey(promptId: string): readonly ['prompt-library', 'detail', string] {
  return ['prompt-library', 'detail', promptId];
}

export interface LibraryPromptListQueryOptions {
  queryFn: (context: QueryFunctionContext) => Promise<LibraryPromptListResponse>;
  queryKey: typeof libraryPromptListQueryKey;
}

export interface LibraryPromptDetailQueryOptions {
  queryFn: (context: QueryFunctionContext) => Promise<LibraryPromptDetailResponse>;
  queryKey: ReturnType<typeof libraryPromptDetailQueryKey>;
  retry: (failureCount: number, error: unknown) => boolean;
}

export function libraryPromptListQueryOptions(): LibraryPromptListQueryOptions {
  return { queryFn: ({ signal }) => listLibraryPrompts({ signal }), queryKey: libraryPromptListQueryKey };
}

export function libraryPromptDetailQueryOptions(promptId: string): LibraryPromptDetailQueryOptions {
  return {
    queryFn: ({ signal }) => getLibraryPrompt(promptId, { signal }),
    queryKey: libraryPromptDetailQueryKey(promptId),
    retry: (failureCount, error) => !isLibraryPromptMissing(error) && failureCount < MAX_RETRIES,
  };
}
