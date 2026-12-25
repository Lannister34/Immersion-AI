import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';

import { ConfirmDeleteControl } from '../../../shared/ui/confirm-delete-control';
import { BookIcon, DownloadIcon, EditIcon, MoreIcon, SlidersIcon } from '../../../shared/ui/icons';
import type { ContextStats } from '../view-models/context-stats';
import { ContextMeter } from './context-meter';

export interface ChatActionsMenuProps {
  deleteError: Error | null;
  exportUrl: string;
  isDeleting: boolean;
  onCancelDelete: () => void;
  onDelete: () => void;
  onOpenContext: () => void;
  onOpenSettings: () => void;
  onRename: () => void;
  stats: ContextStats | undefined;
}

interface MenuItemProps {
  children: ReactNode;
  icon: ReactNode;
  onSelect: () => void;
}

function MenuItem({ children, icon, onSelect }: MenuItemProps) {
  return (
    <button className="menu-item" onClick={onSelect} type="button">
      {icon}
      {children}
    </button>
  );
}

export function ChatActionsMenu({
  deleteError,
  exportUrl,
  isDeleting,
  onCancelDelete,
  onDelete,
  onOpenContext,
  onOpenSettings,
  onRename,
  stats,
}: ChatActionsMenuProps) {
  const [isOpen, setIsOpen] = useState(deleteError !== null);
  const [seenDeleteError, setSeenDeleteError] = useState(deleteError);
  const rootRef = useRef<HTMLDivElement | null>(null);

  if (seenDeleteError !== deleteError) {
    setSeenDeleteError(deleteError);
    if (deleteError !== null) setIsOpen(true);
  }

  const close = useCallback(() => {
    setIsOpen(false);
    if (!isDeleting) onCancelDelete();
  }, [isDeleting, onCancelDelete]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      const isInside = event.target instanceof Node && rootRef.current?.contains(event.target);
      if (!isInside) {
        close();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        close();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [close, isOpen]);

  const pick = (action: () => void) => () => {
    close();
    action();
  };

  return (
    <div className="chat-menu" ref={rootRef}>
      <button
        aria-expanded={isOpen}
        aria-label="Действия с чатом"
        className="btn btn--icon"
        onClick={() => (isOpen ? close() : setIsOpen(true))}
        type="button"
      >
        <MoreIcon size={18} />
      </button>
      {isOpen ? (
        <div className="chat-menu__popover">
          {stats ? <ContextMeter stats={stats} /> : null}
          <MenuItem icon={<SlidersIcon size={16} />} onSelect={pick(onOpenSettings)}>
            Параметры модели
          </MenuItem>
          <MenuItem icon={<BookIcon size={16} />} onSelect={pick(onOpenContext)}>
            Контекст чата
          </MenuItem>
          <MenuItem icon={<EditIcon size={16} />} onSelect={pick(onRename)}>
            Переименовать
          </MenuItem>
          <a className="menu-item" download href={exportUrl} onClick={close}>
            <DownloadIcon size={16} />
            Экспорт
          </a>
          <ConfirmDeleteControl
            cancelText="Отменить"
            confirmLabel="Да, удалить"
            error={deleteError}
            errorFallback="Не удалось удалить чат."
            isPending={isDeleting}
            onCancel={onCancelDelete}
            onConfirm={onDelete}
            question="Удалить весь чат?"
            triggerLabel="Удалить чат"
            variant="menu"
          />
        </div>
      ) : null}
    </div>
  );
}
