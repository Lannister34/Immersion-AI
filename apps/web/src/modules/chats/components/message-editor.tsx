import { type KeyboardEvent, useState } from 'react';
import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import { CHAT_TEXT_LIMITS } from '../view-models/chat-text-limits';
import { planMessageEditSave } from '../view-models/message-edit-save';

export interface MessageEditorProps {
  bubbleClassName: string;
  draft: string;
  hasSubmitted: boolean;
  onDraftChange: (draft: string) => void;
  onEndEdit: () => void;
  onError: (message: string | null) => void;
  onSave: (content: string) => Promise<void>;
  savedContent: string;
}

export function MessageEditor({
  bubbleClassName,
  draft,
  hasSubmitted,
  onDraftChange,
  onEndEdit,
  onError,
  onSave,
  savedContent,
}: MessageEditorProps) {
  const [isSaving, setIsSaving] = useState(false);

  const handleSave = async () => {
    const plan = planMessageEditSave({ draft, hasSubmitted, isSaving, savedContent });
    if (plan.kind === 'ignore') {
      return;
    }
    if (plan.kind === 'close') {
      onEndEdit();
      return;
    }
    setIsSaving(true);
    onError(null);
    try {
      await onSave(plan.content);
      onEndEdit();
    } catch (error) {
      onError(getApiErrorMessage(error, 'Не удалось сохранить сообщение.'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancel = () => {
    if (isSaving) {
      return;
    }
    onError(null);
    onEndEdit();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      handleCancel();
    } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void handleSave();
    }
  };

  return (
    <div className={bubbleClassName} style={{ display: 'grid', gap: 8, padding: 10 }}>
      <textarea
        autoComplete="off"
        autoFocus
        className="textarea"
        maxLength={CHAT_TEXT_LIMITS.messageEdit}
        onChange={(event) => onDraftChange(event.currentTarget.value)}
        onKeyDown={handleKeyDown}
        rows={Math.min(18, Math.max(4, draft.split('\n').length + 1))}
        style={{ minHeight: 120, width: '100%', background: 'transparent', border: '1px solid var(--hairline)' }}
        value={draft}
      />
      <div className="row gap-6" style={{ alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
        <span className="muted bubble-row__edit-hint">
          <span className="kbd">Ctrl</span>+<span className="kbd">Enter</span> сохранить ·{' '}
          <span className="kbd">Esc</span> отменить
        </span>
        <button className="btn btn--xs btn--ghost-bordered" disabled={isSaving} onClick={handleCancel} type="button">
          Отменить
        </button>
        <button
          className="btn btn--xs btn--primary"
          disabled={isSaving || draft.trim().length === 0}
          onClick={() => void handleSave()}
          type="button"
        >
          Сохранить
        </button>
      </div>
    </div>
  );
}
