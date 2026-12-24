import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';

import { BookIcon, DownloadIcon, EditIcon, MoreIcon, SlidersIcon, TrashIcon } from '../../../shared/ui/icons';
import type { ContextStats } from '../view-models/context-stats';
import { ContextMeter } from './context-meter';

export interface ChatActionsMenuProps {
  exportUrl: string;
  isDeleting: boolean;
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
  tone?: 'danger';
}

function MenuItem({ children, icon, onSelect, tone }: MenuItemProps) {
  return (
    <button className="chat-menu__item" data-tone={tone} onClick={onSelect} type="button">
      {icon}
      {children}
    </button>
  );
}

export function ChatActionsMenu({
  exportUrl,
  isDeleting,
  onDelete,
  onOpenContext,
  onOpenSettings,
  onRename,
  stats,
}: ChatActionsMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const close = useCallback(() => {
    setIsOpen(false);
    setIsConfirmingDelete(false);
  }, []);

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
          <a className="chat-menu__item" download href={exportUrl} onClick={close}>
            <DownloadIcon size={16} />
            Экспорт
          </a>
          {isConfirmingDelete ? (
            <div className="chat-menu__confirm" role="group" aria-label="Удаление чата">
              <span>Удалить весь чат?</span>
              <div className="row gap-8">
                <button className="btn btn--danger" disabled={isDeleting} onClick={onDelete} type="button">
                  Да, удалить
                </button>
                <button
                  className="btn"
                  disabled={isDeleting}
                  onClick={() => setIsConfirmingDelete(false)}
                  type="button"
                >
                  Отменить
                </button>
              </div>
            </div>
          ) : (
            <MenuItem icon={<TrashIcon size={16} />} onSelect={() => setIsConfirmingDelete(true)} tone="danger">
              Удалить чат
            </MenuItem>
          )}
        </div>
      ) : null}
    </div>
  );
}
