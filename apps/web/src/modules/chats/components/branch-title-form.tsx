import type { KeyboardEvent } from 'react';

export interface BranchTitleFormProps {
  canSubmit: boolean;
  isBusy: boolean;
  onCancel: () => void;
  onSubmit: () => void;
  onTitleChange: (title: string) => void;
  title: string;
}

export function BranchTitleForm({ canSubmit, isBusy, onCancel, onSubmit, onTitleChange, title }: BranchTitleFormProps) {
  const isSubmitLocked = !canSubmit || isBusy;

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onCancel();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (!isSubmitLocked) {
        onSubmit();
      }
    }
  };

  return (
    <>
      <input
        autoComplete="off"
        autoFocus
        className="input bubble-row__branch-input"
        onChange={(event) => onTitleChange(event.currentTarget.value)}
        onFocus={(event) => event.currentTarget.select()}
        onKeyDown={handleKeyDown}
        placeholder="Название ветки"
        value={title}
      />
      <button
        className="btn btn--xs btn--primary"
        disabled={isSubmitLocked}
        onClick={onSubmit}
        title="Создать ветку"
        type="button"
      >
        Создать
      </button>
      <button className="btn btn--xs" disabled={isBusy} onClick={onCancel} title="Отменить" type="button">
        Отменить
      </button>
    </>
  );
}
