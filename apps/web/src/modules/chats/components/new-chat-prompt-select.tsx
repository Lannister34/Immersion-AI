import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { libraryPromptListQueryOptions } from '../../prompt-library';

export interface NewChatPromptSelectProps {
  disabled: boolean;
  onStart: (promptId: string) => void;
}

const PLACEHOLDER_VALUE = '';

export function NewChatPromptSelect({ disabled, onStart }: NewChatPromptSelectProps) {
  const query = useQuery(libraryPromptListQueryOptions());
  const [promptId, setPromptId] = useState(PLACEHOLDER_VALUE);
  const items = query.data?.items ?? [];

  if (items.length === 0) return null;

  const selected = items.some((item) => item.id === promptId) ? promptId : PLACEHOLDER_VALUE;

  return (
    <div className="row gap-4 new-chat-prompt-select">
      <select
        aria-label="Новый чат с промптом из библиотеки"
        autoComplete="off"
        className="input new-chat-prompt-select__input"
        disabled={disabled}
        onChange={(event) => setPromptId(event.currentTarget.value)}
        title="Системный промпт из библиотеки для нового чата"
        value={selected}
      >
        <option value={PLACEHOLDER_VALUE}>С промптом…</option>
        {items.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name}
          </option>
        ))}
      </select>
      {selected === PLACEHOLDER_VALUE ? null : (
        <button
          className="btn"
          disabled={disabled}
          onClick={() => onStart(selected)}
          title="Начать новый чат с выбранным промптом"
          type="button"
        >
          Начать
        </button>
      )}
    </div>
  );
}
