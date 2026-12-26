import type { SaveCharacterCommand } from '@immersion/contracts/characters';
import { type UseMutationResult, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';

import { useEditorDraftStore } from '../../../shared/drafts/use-editor-draft-store';
import { createCharacterWithAvatar, type SavedCharacterOutcome } from '../api/create-character-with-avatar';
import { updateCharacter } from '../api/save-character';
import { characterDetailQueryKey } from '../queries/character-detail-query';
import { characterListQueryKey } from '../queries/character-list-query';

export interface SaveCharacterRequest {
  avatar: File | null;
  command: SaveCharacterCommand;
}

export interface UseSaveCharacterOptions {
  onSaved: (outcome: SavedCharacterOutcome) => void;
}

export function useSaveCharacter(
  characterId: string | null,
  { onSaved }: UseSaveCharacterOptions,
): UseMutationResult<SavedCharacterOutcome, Error, SaveCharacterRequest> {
  const editorDraftStore = useEditorDraftStore();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ avatar, command }: SaveCharacterRequest): Promise<SavedCharacterOutcome> => {
      if (characterId === null) return createCharacterWithAvatar(command, avatar);
      const { character } = await updateCharacter(characterId, command);
      return { character, failedAvatar: null };
    },
    onSuccess: async (outcome) => {
      const { character } = outcome;
      onSaved(outcome);
      queryClient.setQueryData(characterDetailQueryKey(character.id), { character });
      await queryClient.invalidateQueries({ queryKey: characterListQueryKey });
      if (characterId !== null) return;

      const hasUnsavedWork = editorDraftStore.read('character', character.id) !== null;
      if (hasUnsavedWork) {
        await navigate({ params: { characterId: character.id }, to: '/characters/$characterId' });
      } else {
        await navigate({ to: '/characters' });
      }
    },
  });
}
