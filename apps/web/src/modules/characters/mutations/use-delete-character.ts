import type { UseMutationResult } from '@tanstack/react-query';

import { useEditorDraftStore } from '../../../shared/drafts/use-editor-draft-store';
import { useDeleteEntity } from '../../../shared/hooks/use-delete-entity';
import { chatListQueryKey } from '../../chats/data';
import { deleteCharacter } from '../api/delete-character';
import { characterDetailQueryKey } from '../queries/character-detail-query';
import { characterListQueryKey } from '../queries/character-list-query';

export interface UseDeleteCharacterOptions {
  onSuccess?: () => void | Promise<void>;
}

export function useDeleteCharacter(
  characterId: string,
  options: UseDeleteCharacterOptions = {},
): UseMutationResult<void, Error, void> {
  const editorDraftStore = useEditorDraftStore();

  return useDeleteEntity({
    deleteEntity: () => deleteCharacter(characterId),
    detailQueryKey: characterDetailQueryKey(characterId),
    dropDraft: () => {
      editorDraftStore.discard('character', characterId);
      editorDraftStore.discard('character-avatar', characterId);
    },
    listQueryKeys: [characterListQueryKey, chatListQueryKey],
    onDeleted: options.onSuccess,
  });
}
