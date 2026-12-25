import { ConfirmDeleteControl } from '../../../shared/ui/confirm-delete-control';
import { useDeleteCharacter } from '../mutations/use-delete-character';

export interface CharacterDeleteControlProps {
  characterId: string;
  variant: 'overlay' | 'row';
}

export function CharacterDeleteControl({ characterId, variant }: CharacterDeleteControlProps) {
  const deleteMutation = useDeleteCharacter(characterId);

  return (
    <ConfirmDeleteControl
      confirmLabel="Удалить"
      confirmTitle="Удалить карточку без возможности восстановления"
      error={deleteMutation.error}
      errorFallback="Не удалось удалить персонажа."
      isPending={deleteMutation.isPending}
      onCancel={deleteMutation.reset}
      onConfirm={() => deleteMutation.mutate()}
      triggerLabel="Удалить карточку"
      variant={variant}
    />
  );
}
