import { useState } from 'react';
import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import { useCopyFeedback } from '../../../shared/hooks/use-copy-feedback';
import { BranchIcon, CopyIcon, EditIcon, RefreshIcon, TrashIcon } from '../../../shared/ui/icons';
import { BranchTitleForm } from './branch-title-form';

export interface MessageActionBarProps {
  branchTitle: string | null;
  branchTitleDefault: string;
  canChangeMessages: boolean;
  canRegenerate: boolean;
  content: string;
  onBranch: (title?: string) => Promise<void>;
  onBranchTitleChange: (title: string | null) => void;
  onDelete: () => Promise<void>;
  onError: (message: string | null) => void;
  onRegenerate: () => Promise<void>;
  onStartEdit: () => void;
}

export function MessageActionBar({
  branchTitle,
  branchTitleDefault,
  canChangeMessages,
  canRegenerate,
  content,
  onBranch,
  onBranchTitleChange,
  onDelete,
  onError,
  onRegenerate,
  onStartEdit,
}: MessageActionBarProps) {
  const [isBusy, setIsBusy] = useState(false);
  const copyFeedback = useCopyFeedback();
  const isLocked = !canChangeMessages || isBusy;

  const runChange = async (change: () => Promise<void>, failureMessage: string) => {
    setIsBusy(true);
    onError(null);
    try {
      await change();
    } catch (error) {
      onError(getApiErrorMessage(error, failureMessage));
    } finally {
      setIsBusy(false);
    }
  };

  const handleRegenerate = async () => {
    setIsBusy(true);
    try {
      await onRegenerate();
    } finally {
      setIsBusy(false);
    }
  };

  const submitBranch = async (typedTitle: string) => {
    const title = typedTitle.trim();
    await onBranch(title.length > 0 ? title : undefined);
    onBranchTitleChange(null);
  };

  return (
    <div className="row gap-4 bubble-row__actions">
      {canRegenerate ? (
        <button
          className="btn btn--xs"
          disabled={isLocked}
          onClick={() => void handleRegenerate()}
          title="Перегенерировать"
          type="button"
        >
          <RefreshIcon size={12} />
        </button>
      ) : null}
      <button className="btn btn--xs" onClick={() => void copyFeedback.copy(content)} title="Копировать" type="button">
        <CopyIcon size={12} />
      </button>
      <button className="btn btn--xs" disabled={isLocked} onClick={onStartEdit} title="Редактировать" type="button">
        <EditIcon size={12} />
      </button>
      <button
        className="btn btn--xs"
        disabled={isLocked}
        onClick={() => void runChange(onDelete, 'Не удалось удалить сообщение.')}
        title="Удалить сообщение"
        type="button"
      >
        <TrashIcon size={12} />
      </button>
      {branchTitle !== null ? (
        <BranchTitleForm
          canSubmit={canChangeMessages}
          isBusy={isBusy}
          onCancel={() => onBranchTitleChange(null)}
          onSubmit={() => void runChange(() => submitBranch(branchTitle), 'Не удалось создать ветку.')}
          onTitleChange={onBranchTitleChange}
          title={branchTitle}
        />
      ) : (
        <button
          className="btn btn--xs"
          disabled={isLocked}
          onClick={() => onBranchTitleChange(branchTitleDefault)}
          title="Разветвить с этой реплики"
          type="button"
        >
          <BranchIcon size={12} />
        </button>
      )}
      {copyFeedback.label ? (
        <span className="bubble-row__copy-feedback">
          <span className="muted bubble-row__copy-label">{copyFeedback.label}</span>
        </span>
      ) : null}
    </div>
  );
}
