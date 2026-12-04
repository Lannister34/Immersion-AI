import { useState } from 'react';
import { formatRelative } from '../../../shared/lib/format-relative';
import { pluralRu } from '../../../shared/lib/plural';
import { Avatar } from '../../../shared/ui/avatar';
import { EditIcon } from '../../../shared/ui/icons';
import type { ContextStats } from '../view-models/context-stats';
import { ChatTitleEditor } from './chat-title-editor';
import { ContextMeter } from './context-meter';

export interface ChatHeaderProps {
  avatarUrl: string | null;
  canGenerateTitle: boolean;
  characterName: string;
  errorMessage: string | null;
  isGeneratingTitle: boolean;
  isRenaming: boolean;
  messageCount: number;
  onGenerateTitle: () => void;
  onRename: (title: string) => void;
  stats: ContextStats | undefined;
  title: string;
  updatedAt: string;
}

export function ChatHeader({
  avatarUrl,
  canGenerateTitle,
  characterName,
  errorMessage,
  isGeneratingTitle,
  isRenaming,
  messageCount,
  onGenerateTitle,
  onRename,
  stats,
  title,
  updatedAt,
}: ChatHeaderProps) {
  const [isEditingTitle, setIsEditingTitle] = useState(false);

  return (
    <div className="row gap-12 chat-header">
      <Avatar name={characterName} size={36} url={avatarUrl} />
      <div style={{ flex: 1, minWidth: 0 }}>
        {isEditingTitle ? (
          <ChatTitleEditor
            canGenerateTitle={canGenerateTitle}
            isGeneratingTitle={isGeneratingTitle}
            isRenaming={isRenaming}
            onClose={() => setIsEditingTitle(false)}
            onGenerateTitle={onGenerateTitle}
            onRename={onRename}
            title={title}
          />
        ) : (
          <div className="row gap-6" style={{ alignItems: 'center' }}>
            <h1 className="truncate" style={{ fontSize: 'var(--fz-md)', fontWeight: 600, margin: 0 }}>
              {title}
            </h1>
            <button
              className="chat-header__rename"
              onClick={() => setIsEditingTitle(true)}
              title="Переименовать чат"
              type="button"
            >
              <EditIcon size={12} />
            </button>
          </div>
        )}
        <div className="muted row gap-6" style={{ alignItems: 'center', fontSize: 'var(--fz-xs)' }}>
          <span>
            {pluralRu(messageCount, ['сообщение', 'сообщения', 'сообщений'])} · изменён {formatRelative(updatedAt)}
          </span>
          {errorMessage ? <span style={{ color: 'var(--danger)' }}>{errorMessage}</span> : null}
        </div>
      </div>
      {stats ? <ContextMeter stats={stats} /> : null}
    </div>
  );
}
