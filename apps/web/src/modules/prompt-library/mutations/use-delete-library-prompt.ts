import { type UseMutationResult, useMutation, useQueryClient } from '@tanstack/react-query';

import { useEditorDraftStore } from '../../../shared/drafts/use-editor-draft-store';
import { deleteLibraryPrompt } from '../api/library-prompt-requests';
import { libraryPromptDetailQueryKey, libraryPromptListQueryKey } from '../queries/library-prompt-queries';

export interface UseDeleteLibraryPromptOptions {
  onSuccess?: () => void | Promise<void>;
}

export function useDeleteLibraryPrompt(
  promptId: string,
  options: UseDeleteLibraryPromptOptions = {},
): UseMutationResult<void, Error, void> {
  const queryClient = useQueryClient();
  const editorDraftStore = useEditorDraftStore();

  return useMutation({
    mutationFn: () => deleteLibraryPrompt(promptId),
    onSuccess: async () => {
      editorDraftStore.discard('library-prompt', promptId);
      queryClient.removeQueries({ queryKey: libraryPromptDetailQueryKey(promptId) });
      await queryClient.invalidateQueries({ queryKey: libraryPromptListQueryKey });
      await options.onSuccess?.();
    },
  });
}
