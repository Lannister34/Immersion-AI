import { useRef, useState } from 'react';

import { SparkleIcon } from '../../../shared/ui/icons';
import { CHAT_TEXT_LIMITS } from '../view-models/chat-text-limits';

export interface ChatTitleEditorProps {
  canGenerateTitle: boolean;
  isGeneratingTitle: boolean;
  isRenaming: boolean;
  onClose: () => void;
  onGenerateTitle: () => void;
  onRename: (title: string) => void;
  title: string;
}

export function ChatTitleEditor({
  canGenerateTitle,
  isGeneratingTitle,
  isRenaming,
  onClose,
  onGenerateTitle,
  onRename,
  title,
}: ChatTitleEditorProps) {
  const [draftTitle, setDraftTitle] = useState(title);
  const isClosedRef = useRef(false);

  const close = () => {
    isClosedRef.current = true;
    onClose();
  };

  const commit = () => {
    if (isClosedRef.current || isRenaming) {
      return;
    }
    const value = draftTitle.trim();
    if (value.length > 0 && value !== title) {
      onRename(value);
    }
    close();
  };

  return (
    <div className="row gap-8" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
      <input
        aria-label="Название чата"
        autoComplete="off"
        autoFocus
        className="input chat-title-editor__input"
        disabled={isRenaming}
        maxLength={CHAT_TEXT_LIMITS.title}
        onBlur={commit}
        onChange={(event) => {
          const { value } = event.currentTarget;
          setDraftTitle(value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            commit();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            close();
          }
        }}
        value={draftTitle}
      />
      <button
        className="btn btn--xs btn--primary"
        onClick={commit}
        onMouseDown={(event) => event.preventDefault()}
        type="button"
      >
        Готово
      </button>
      {canGenerateTitle ? (
        <span className="muted" style={{ fontSize: 'var(--fz-xs)' }}>
          или{' '}
          <button
            className="chat-title-editor__generate"
            disabled={isGeneratingTitle}
            onClick={() => {
              close();
              onGenerateTitle();
            }}
            onMouseDown={(event) => event.preventDefault()}
            style={{ color: 'var(--accent)' }}
            type="button"
          >
            <SparkleIcon size={11} /> {isGeneratingTitle ? 'генерируем…' : 'сгенерировать по переписке'}
          </button>
        </span>
      ) : null}
    </div>
  );
}
