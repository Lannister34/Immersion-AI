import type { UseMutationResult } from '@tanstack/react-query';

import { ConfirmDeleteControl } from '../../../shared/ui/confirm-delete-control';
import { ChatIcon } from '../../../shared/ui/icons';
import type { StartChat } from '../../chat-start';

export interface CharacterEntityActionsProps {
  characterId: string;
  isDirty: boolean;
  isSaving: boolean;
  remove: UseMutationResult<void, Error, void>;
  startChat: StartChat;
}

export function CharacterEntityActions({
  characterId,
  isDirty,
  isSaving,
  remove,
  startChat,
}: CharacterEntityActionsProps) {
  return (
    <ConfirmDeleteControl
      actionsBefore={
        <button
          className="btn btn--primary"
          disabled={startChat.isPending || isSaving || remove.isPending || isDirty}
          onClick={() => startChat.start({ characterId })}
          title={isDirty ? 'Сначала сохрани изменения' : 'Создать новый чат с этим персонажем'}
          type="button"
        >
          <ChatIcon size={14} /> <span className="btn__label">{startChat.isPending ? '…' : 'Начать чат'}</span>
        </button>
      }
      confirmLabel="Да, удалить"
      disabled={isSaving}
      error={remove.error}
      errorFallback="Не удалось удалить персонажа."
      isPending={remove.isPending}
      onCancel={remove.reset}
      onConfirm={() => remove.mutate()}
      question="удалить персонажа?"
      triggerLabel="Удалить"
      triggerTitle="Удалить файл персонажа"
      variant="toolbar"
    />
  );
}
