import type { UseMutationResult } from '@tanstack/react-query';

import { useEditorDraftStore } from '../../../shared/drafts/use-editor-draft-store';
import { useDeleteEntity } from '../../../shared/hooks/use-delete-entity';
import { deleteLibraryPrompt } from '../api/library-prompt-requests';
import { libraryPromptDetailQueryKey, libraryPromptListQueryKey } from '../queries/library-prompt-queries';

export interface UseDeleteLibraryPromptOptions {
  onSuccess?: () => void | Promise<void>;
}

export function useDeleteLibraryPrompt(
  promptId: string,
  options: UseDeleteLibraryPromptOptions = {},
): UseMutationResult<void, Error, void> {
  const editorDraftStore = useEditorDraftStore();

  return useDeleteEntity({
    deleteEntity: () => deleteLibraryPrompt(promptId),
    detailQueryKey: libraryPromptDetailQueryKey(promptId),
    dropDraft: () => editorDraftStore.discard('library-prompt', promptId),
    listQueryKeys: [libraryPromptListQueryKey],
    onDeleted: options.onSuccess,
  });
}
