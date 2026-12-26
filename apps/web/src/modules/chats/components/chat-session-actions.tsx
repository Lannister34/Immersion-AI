import type { UseMutationResult } from '@tanstack/react-query';

import { ConfirmDeleteControl } from '../../../shared/ui/confirm-delete-control';
import { DownloadIcon } from '../../../shared/ui/icons';
import { chatExportUrl } from '../api/chat-export-url';
import { useChatPanelStore } from '../store/chat-panel-store';
import type { ContextStats } from '../view-models/context-stats';
import { ChatActionsMenu } from './chat-actions-menu';

export interface ChatSessionActionsProps {
  chatId: string;
  deletion: Pick<UseMutationResult<void, Error, void>, 'error' | 'isPending' | 'mutate' | 'reset'>;
  isNarrowViewport: boolean;
  onRename: () => void;
  stats: ContextStats | undefined;
}

export function ChatSessionActions({ chatId, deletion, isNarrowViewport, onRename, stats }: ChatSessionActionsProps) {
  const openPanelTab = useChatPanelStore((state) => state.open);
  const exportUrl = chatExportUrl(chatId);

  if (isNarrowViewport) {
    return (
      <ChatActionsMenu
        deleteError={deletion.error}
        exportUrl={exportUrl}
        isDeleting={deletion.isPending}
        onCancelDelete={deletion.reset}
        onDelete={() => deletion.mutate()}
        onOpenContext={() => openPanelTab('context')}
        onOpenSettings={() => openPanelTab('model')}
        onRename={onRename}
        stats={stats}
      />
    );
  }

  return (
    <>
      <a className="btn" download href={exportUrl} title="Скачать JSONL-снимок чата">
        <DownloadIcon size={14} /> <span className="btn__label">Экспорт</span>
      </a>
      <ConfirmDeleteControl
        cancelText="Отменить"
        confirmLabel="Да, удалить"
        error={deletion.error}
        errorFallback="Не удалось удалить чат."
        isPending={deletion.isPending}
        onCancel={deletion.reset}
        onConfirm={() => deletion.mutate()}
        question="удалить весь чат?"
        triggerLabel="Удалить"
        triggerTitle="Удалить чат"
        variant="toolbar"
      />
    </>
  );
}
