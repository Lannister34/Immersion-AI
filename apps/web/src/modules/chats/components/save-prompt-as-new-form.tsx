import { LIBRARY_PROMPT_NAME_MAX_LENGTH } from '@immersion/contracts/prompt-library';
import { useState } from 'react';

export interface SavePromptAsNewFormProps {
  defaultName: string;
  isPending: boolean;
  onCancel: () => void;
  onSave: (name: string) => void;
}

export function SavePromptAsNewForm({ defaultName, isPending, onCancel, onSave }: SavePromptAsNewFormProps) {
  const [name, setName] = useState(defaultName);
  const trimmed = name.trim();

  return (
    <form
      className="col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (trimmed.length > 0) onSave(trimmed);
      }}
    >
      <label className="muted" htmlFor="chat-system-prompt-new-name" style={{ fontSize: 'var(--fz-2xs)' }}>
        Имя нового промпта в библиотеке
      </label>
      <input
        autoComplete="off"
        className="input"
        id="chat-system-prompt-new-name"
        maxLength={LIBRARY_PROMPT_NAME_MAX_LENGTH}
        onChange={(event) => setName(event.currentTarget.value)}
        value={name}
      />
      <div className="row gap-6" style={{ flexWrap: 'wrap' }}>
        <button className="btn btn--xs btn--primary" disabled={isPending || trimmed.length === 0} type="submit">
          {isPending ? 'Сохраняем…' : 'Сохранить'}
        </button>
        <button className="btn btn--xs btn--ghost-bordered" disabled={isPending} onClick={onCancel} type="button">
          Отмена
        </button>
      </div>
    </form>
  );
}
