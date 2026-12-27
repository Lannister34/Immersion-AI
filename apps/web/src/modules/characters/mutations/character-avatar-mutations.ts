import type { CharacterDetailResponse } from '@immersion/contracts/characters';
import type { MutationKey, MutationOptions, QueryClient } from '@tanstack/react-query';

import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import type { EditorDraftStore } from '../../../shared/drafts/editor-draft-store';
import { readImageUpload } from '../../../shared/lib/read-image-upload';
import { deleteCharacterAvatar, uploadCharacterAvatar } from '../api/character-avatar';
import { characterDetailQueryKey } from '../queries/character-detail-query';
import { characterListQueryKey } from '../queries/character-list-query';

export interface CharacterAvatarMutationsConfig {
  characterId: string | null;
  editorDraftStore: EditorDraftStore;
  queryClient: QueryClient;
}

export interface CharacterAvatarMutations {
  mutationKey: MutationKey;
  remove: MutationOptions<void, Error, void>;
  upload: MutationOptions<CharacterDetailResponse, Error, File>;
}

function requireSaved(characterId: string | null): string {
  if (characterId === null) throw new Error('Character is not saved yet.');
  return characterId;
}

export function characterAvatarMutations({
  characterId,
  editorDraftStore,
  queryClient,
}: CharacterAvatarMutationsConfig): CharacterAvatarMutations {
  const mutationKey = ['characters', 'avatar', characterId];
  const settle = async () => {
    if (characterId !== null) {
      await queryClient.invalidateQueries({ queryKey: characterDetailQueryKey(characterId) });
      editorDraftStore.discard('character-avatar', characterId);
    }
    await queryClient.invalidateQueries({ queryKey: characterListQueryKey });
  };

  return {
    mutationKey,
    remove: {
      mutationFn: async () => deleteCharacterAvatar(requireSaved(characterId)),
      mutationKey,
      onSuccess: settle,
    },
    upload: {
      mutationFn: async (file) => uploadCharacterAvatar(requireSaved(characterId), await readImageUpload(file)),
      mutationKey,
      onError: (error, file) => {
        if (editorDraftStore.read('character-avatar', characterId) === null) return;
        const failure = getApiErrorMessage(error, 'Не удалось загрузить аватар.');
        editorDraftStore.write('character-avatar', characterId, { failure, file }, null);
      },
      onSuccess: settle,
    },
  };
}
