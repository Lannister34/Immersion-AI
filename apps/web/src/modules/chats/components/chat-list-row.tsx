import type { ChatSummaryDto } from '@immersion/contracts/chats';
import { Link } from '@tanstack/react-router';

import { formatRelative } from '../../../shared/lib/format-relative';
import { Avatar } from '../../../shared/ui/avatar';
import { ConfirmDeleteControl } from '../../../shared/ui/confirm-delete-control';
import { useDeleteChat } from '../mutations/use-delete-chat';
import { stripMessageMarkup } from '../view-models/strip-message-markup';

interface ChatListRowProps {
  chat: ChatSummaryDto;
}

export function ChatListRow({ chat }: ChatListRowProps) {
  const displayName = chat.characterName ?? chat.title;
  const subline = chat.characterName ? chat.title : 'свободный чат';
  const preview = chat.lastMessagePreview ? stripMessageMarkup(chat.lastMessagePreview) : 'Сообщений пока нет.';
  const deleteMutation = useDeleteChat(chat.id);

  return (
    <div className="chat-row">
      <Link
        aria-label={`Открыть чат: ${displayName}`}
        params={{ chatId: chat.id }}
        style={{ position: 'absolute', inset: 0, zIndex: 1, cursor: 'pointer' }}
        to="/chat/$chatId"
      />
      <Avatar name={displayName} size={36} url={chat.characterAvatarUrl} />
      <div className="chat-row__title">
        <strong className="truncate" style={{ display: 'block', fontSize: 'var(--fz-md)' }}>
          {displayName}
        </strong>
        <div className="muted truncate mt-4" style={{ fontSize: 'var(--fz-xs)' }}>
          {subline}
        </div>
      </div>
      <div className="muted truncate chat-row__preview">{preview}</div>
      <div className="muted mono tnum chat-row__time">{formatRelative(chat.updatedAt)}</div>
      <div className="row gap-4 chat-row__actions">
        <ConfirmDeleteControl
          actionsBefore={<span className="tag mono tnum">{chat.messageCount}</span>}
          cancelTitle="Отменить"
          confirmLabel="Удалить"
          error={deleteMutation.error}
          errorFallback="Не удалось удалить чат."
          iconSize={12}
          isPending={deleteMutation.isPending}
          onCancel={deleteMutation.reset}
          onConfirm={() => deleteMutation.mutate()}
          pendingLabel="Удалить"
          triggerLabel="Удалить чат"
          variant="row"
        />
      </div>
    </div>
  );
}
