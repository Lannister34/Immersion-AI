import type { UseMutationResult } from '@tanstack/react-query';

import { useEditorDraftStore } from '../../../shared/drafts/use-editor-draft-store';
import { useDeleteEntity } from '../../../shared/hooks/use-delete-entity';
import { deleteLorebook } from '../api/delete-lorebook';
import { lorebookDetailQueryKey } from '../queries/lorebook-detail-query';
import { lorebookListQueryKey } from '../queries/lorebook-list-query';

export interface UseDeleteLorebookOptions {
  onSuccess?: () => void | Promise<void>;
}

export function useDeleteLorebook(
  lorebookId: string,
  options: UseDeleteLorebookOptions = {},
): UseMutationResult<void, Error, void> {
  const editorDraftStore = useEditorDraftStore();

  return useDeleteEntity({
    deleteEntity: () => deleteLorebook(lorebookId),
    detailQueryKey: lorebookDetailQueryKey(lorebookId),
    dropDraft: () => editorDraftStore.discard('lorebook', lorebookId),
    listQueryKeys: [lorebookListQueryKey],
    onDeleted: options.onSuccess,
  });
}
