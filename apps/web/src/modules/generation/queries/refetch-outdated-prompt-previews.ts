import type { ChatReplyPromptPreviewResponse, GenerationReadinessResponse } from '@immersion/contracts/generation';
import type { QueryClient } from '@tanstack/react-query';

import { isChatReplyPromptPreviewQueryKey } from './chat-reply-prompt-preview-query';

function namesSameModel(previewed: GenerationReadinessResponse, current: GenerationReadinessResponse): boolean {
  if (previewed.status === 'blocked' || current.status === 'blocked') {
    return previewed.status === current.status;
  }

  return (
    previewed.mode === current.mode &&
    previewed.activeProvider === current.activeProvider &&
    previewed.runtime?.model === current.runtime?.model
  );
}

export function refetchOutdatedPromptPreviews(queryClient: QueryClient, readiness: GenerationReadinessResponse): void {
  const previews = queryClient.getQueriesData<ChatReplyPromptPreviewResponse>({
    predicate: ({ queryKey, state }) => !state.isInvalidated && isChatReplyPromptPreviewQueryKey(queryKey),
  });

  for (const [queryKey, preview] of previews) {
    if (preview && !namesSameModel(preview.provider.readiness, readiness)) {
      void queryClient.invalidateQueries({ exact: true, queryKey });
    }
  }
}
