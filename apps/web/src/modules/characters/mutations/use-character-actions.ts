import type { CharacterSummaryDto } from '@immersion/contracts/characters';
import type { UseMutationResult } from '@tanstack/react-query';
import { useState } from 'react';

import { useDeleteCharacter } from './use-delete-character';

export interface CharacterActions {
  confirmDelete: boolean;
  deleteMutation: UseMutationResult<void, Error, void>;
  handleAskDelete: () => void;
  handleCancelDelete: () => void;
  handleConfirmDelete: () => void;
}

export function useCharacterActions(character: CharacterSummaryDto): CharacterActions {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const deleteMutation = useDeleteCharacter(character.id, {
    onSuccess: () => {
      setConfirmDelete(false);
    },
  });

  return {
    confirmDelete,
    deleteMutation,
    handleAskDelete: () => setConfirmDelete(true),
    handleCancelDelete: () => setConfirmDelete(false),
    handleConfirmDelete: () => deleteMutation.mutate(),
  };
}
