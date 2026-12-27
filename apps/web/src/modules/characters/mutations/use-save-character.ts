import type {
  CharacterDetailDto,
  CharacterDetailResponse,
  SaveCharacterCommand,
} from '@immersion/contracts/characters';
import { type UseMutationResult, useMutation, useQueryClient } from '@tanstack/react-query';

import { useEditorDraftStore } from '../../../shared/drafts/use-editor-draft-store';
import { createCharacter, updateCharacter } from '../api/save-character';
import { characterDetailQueryKey } from '../queries/character-detail-query';
import { characterListQueryKey } from '../queries/character-list-query';
import { characterAvatarMutations } from './character-avatar-mutations';

export interface SaveCharacterRequest {
  avatar: File | null;
  command: SaveCharacterCommand;
}

export interface UseSaveCharacterOptions {
  onSaved: (character: CharacterDetailDto) => void;
}

export function useSaveCharacter(
  characterId: string | null,
  { onSaved }: UseSaveCharacterOptions,
): UseMutationResult<CharacterDetailResponse, Error, SaveCharacterRequest> {
  const editorDraftStore = useEditorDraftStore();
  const queryClient = useQueryClient();

  const uploadFirstAvatar = (createdId: string, file: File) => {
    const { upload } = characterAvatarMutations({ characterId: createdId, editorDraftStore, queryClient });
    editorDraftStore.write('character-avatar', createdId, { failure: null, file }, null);
    return queryClient.getMutationCache().build(queryClient, upload).execute(file);
  };

  return useMutation({
    mutationFn: ({ command }: SaveCharacterRequest) =>
      characterId === null ? createCharacter(command) : updateCharacter(characterId, command),
    onSuccess: async ({ character }, { avatar }) => {
      onSaved(character);
      queryClient.setQueryData(characterDetailQueryKey(character.id), { character });
      const refreshList = queryClient.invalidateQueries({ queryKey: characterListQueryKey });
      if (characterId !== null) return refreshList;

      await Promise.allSettled([refreshList, avatar && uploadFirstAvatar(character.id, avatar)]);
    },
  });
}
