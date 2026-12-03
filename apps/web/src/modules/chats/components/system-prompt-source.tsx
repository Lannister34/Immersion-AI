import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import {
  isLibraryPromptConflict,
  isLibraryPromptMissing,
  libraryPromptDetailQueryOptions,
  libraryPromptErrorMessage,
  libraryPromptListQueryOptions,
} from '../../prompt-library';
import type { AutoSavedGenerationSettings } from '../mutations/use-auto-saved-generation-settings';
import { useLibraryPromptLinkActions, type WorldNotesLink } from '../mutations/use-library-prompt-link-actions';
import {
  type LibrarySourceState,
  libraryPromptNameFromId,
  systemPromptMode,
  wouldLoseChatText,
} from '../view-models/system-prompt-link';
import { LibraryLinkPanel } from './library-link-panel';
import { SavePromptAsNewForm } from './save-prompt-as-new-form';

export interface SystemPromptSourceProps {
  form: AutoSavedGenerationSettings;
  worldNotes: WorldNotesLink;
}

const CONSTRUCTOR_VALUE = 'constructor';
const MANUAL_VALUE = 'manual';
const PROMPT_VALUE_PREFIX = 'prompt:';
const NEW_MANUAL_PROMPT_NAME = 'Мой промпт';

export function SystemPromptSource({ form, worldNotes }: SystemPromptSourceProps) {
  const actions = useLibraryPromptLinkActions(form, worldNotes);
  const [pendingChoice, setPendingChoice] = useState<string | null>(null);
  const [isNamingManual, setIsNamingManual] = useState(false);
  const origin = form.draft.systemPromptOrigin;
  const mode = systemPromptMode(form.draft);
  const listQuery = useQuery(libraryPromptListQueryOptions());
  const sourceQuery = useQuery({
    ...libraryPromptDetailQueryOptions(origin?.promptId ?? ''),
    enabled: origin !== null,
    staleTime: 0,
  });

  let source: LibrarySourceState = { kind: 'loading' };
  if (sourceQuery.isError) {
    source = isLibraryPromptMissing(sourceQuery.error) ? { kind: 'missing' } : { kind: 'unavailable' };
  } else if (sourceQuery.data) source = { kind: 'found', prompt: sourceQuery.data.prompt };

  const items = listQuery.data?.items ?? [];
  const listedSource = origin ? items.find((item) => item.id === origin.promptId) : undefined;
  const sourceName =
    sourceQuery.data?.prompt.name ?? listedSource?.name ?? (origin ? libraryPromptNameFromId(origin.promptId) : '');
  const selectValue = origin ? `${PROMPT_VALUE_PREFIX}${origin.promptId}` : mode;

  const apply = (value: string) => {
    actions.resetError();
    setIsNamingManual(false);
    if (value === CONSTRUCTOR_VALUE) form.replaceSystemPrompt('', null);
    else if (value.startsWith(PROMPT_VALUE_PREFIX)) actions.pickLibraryPrompt(value.slice(PROMPT_VALUE_PREFIX.length));
  };

  const choose = (value: string) => {
    actions.resetError();
    setPendingChoice(value === selectValue ? null : value);
  };

  const losesChatText = wouldLoseChatText(form.draft);

  const errorText =
    actions.error && !(actions.failedCommand?.kind === 'save-to-source' && isLibraryPromptConflict(actions.error))
      ? libraryPromptErrorMessage(
          actions.error,
          actions.failedCommand?.kind === 'pick'
            ? 'Не удалось взять промпт из библиотеки.'
            : 'Не удалось сохранить промпт.',
        )
      : null;

  return (
    <div className="col gap-6">
      <label htmlFor="chat-system-prompt-source" style={{ fontSize: 'var(--fz-sm)', fontWeight: 600 }}>
        Системный промпт
      </label>
      <span className="muted" style={{ fontSize: 'var(--fz-2xs)', lineHeight: 1.5 }}>
        Конструктор собирает промпт из персонажа, сценария и лорбуков. Промпт из библиотеки копируется в чат и уходит
        как есть.
      </span>
      <select
        autoComplete="off"
        className="input"
        disabled={actions.isPending}
        id="chat-system-prompt-source"
        onChange={(event) => choose(event.currentTarget.value)}
        value={pendingChoice ?? selectValue}
      >
        <option value={CONSTRUCTOR_VALUE}>Конструктор</option>
        {mode === 'manual' ? <option value={MANUAL_VALUE}>Свой текст</option> : null}
        {origin && !listedSource ? (
          <option value={selectValue}>
            {source.kind === 'missing' ? `${sourceName} (удалён из библиотеки)` : sourceName}
          </option>
        ) : null}
        {items.length > 0 ? (
          <optgroup label="Библиотека">
            {items.map((item) => (
              <option key={item.id} value={`${PROMPT_VALUE_PREFIX}${item.id}`}>
                {item.name}
              </option>
            ))}
          </optgroup>
        ) : null}
      </select>

      {pendingChoice !== null ? (
        <div
          className={losesChatText ? 'alert alert--warn col gap-8' : 'col gap-8'}
          role={losesChatText ? 'alert' : undefined}
          style={{ borderRadius: 8, fontSize: 'var(--fz-2xs)' }}
        >
          {losesChatText ? <span>Текст промпта в этом чате будет заменён, правки пропадут.</span> : null}
          <div className="row gap-6">
            <button
              className="btn btn--xs btn--ghost-bordered"
              disabled={actions.isPending}
              onClick={() => {
                apply(pendingChoice);
                setPendingChoice(null);
              }}
              type="button"
            >
              {losesChatText ? 'Заменить' : 'Применить'}
            </button>
            <button className="btn btn--xs btn--ghost-bordered" onClick={() => setPendingChoice(null)} type="button">
              Отмена
            </button>
          </div>
        </div>
      ) : null}

      {origin ? (
        <LibraryLinkPanel
          actions={actions}
          form={form}
          key={origin.promptId}
          origin={origin}
          source={source}
          sourceName={sourceName}
        />
      ) : null}

      {mode === 'manual' && isNamingManual ? (
        <SavePromptAsNewForm
          defaultName={NEW_MANUAL_PROMPT_NAME}
          isPending={actions.isPending}
          onCancel={() => setIsNamingManual(false)}
          onSave={(name) => {
            actions.saveAsNew(name);
            setIsNamingManual(false);
          }}
        />
      ) : null}
      {mode === 'manual' && !isNamingManual ? (
        <div className="row gap-6">
          <button
            className="btn btn--xs btn--ghost-bordered"
            disabled={actions.isPending}
            onClick={() => {
              actions.resetError();
              setIsNamingManual(true);
            }}
            type="button"
          >
            Сохранить в библиотеку
          </button>
        </div>
      ) : null}

      {errorText ? (
        <span role="alert" style={{ color: 'var(--danger)', fontSize: 'var(--fz-2xs)' }}>
          {errorText}
        </span>
      ) : null}
    </div>
  );
}
