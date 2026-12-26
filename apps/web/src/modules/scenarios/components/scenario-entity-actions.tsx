import type { UseMutationResult } from '@tanstack/react-query';

import { ConfirmDeleteControl } from '../../../shared/ui/confirm-delete-control';
import { ChatIcon } from '../../../shared/ui/icons';
import type { StartChat } from '../../chat-start';

export interface ScenarioEntityActionsProps {
  isDirty: boolean;
  isSaving: boolean;
  remove: UseMutationResult<void, Error, void>;
  scenarioId: string;
  startChat: StartChat;
}

export function ScenarioEntityActions({
  isDirty,
  isSaving,
  remove,
  scenarioId,
  startChat,
}: ScenarioEntityActionsProps) {
  return (
    <ConfirmDeleteControl
      actionsBefore={
        <button
          className="btn btn--primary"
          disabled={startChat.isPending || isSaving || remove.isPending || isDirty}
          onClick={() => startChat.start({ scenarioId })}
          title={isDirty ? 'Сначала сохрани изменения' : 'Создать новый чат с этим сценарием'}
          type="button"
        >
          <ChatIcon size={14} /> <span className="btn__label">{startChat.isPending ? '…' : 'Начать чат'}</span>
        </button>
      }
      confirmLabel="Да, удалить"
      disabled={isSaving}
      error={remove.error}
      errorFallback="Не удалось удалить сценарий."
      isPending={remove.isPending}
      onCancel={remove.reset}
      onConfirm={() => remove.mutate()}
      question="удалить сценарий?"
      triggerLabel="Удалить"
      triggerTitle="Удалить сценарий"
      variant="toolbar"
    />
  );
}
