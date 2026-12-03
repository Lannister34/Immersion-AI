import type { ChatSystemPromptOriginDto } from '@immersion/contracts/chats';
import { type ReactNode, useState } from 'react';

import { isLibraryPromptConflict, libraryPromptCopyName } from '../../prompt-library';
import type { AutoSavedGenerationSettings } from '../mutations/use-auto-saved-generation-settings';
import type { LibraryPromptLinkActions } from '../mutations/use-library-prompt-link-actions';
import { deriveLibraryLinkStatus, type LibrarySourceState } from '../view-models/system-prompt-link';
import { SavePromptAsNewForm } from './save-prompt-as-new-form';

export interface LibraryLinkPanelProps {
  actions: LibraryPromptLinkActions;
  form: AutoSavedGenerationSettings;
  origin: ChatSystemPromptOriginDto;
  source: LibrarySourceState;
  sourceName: string;
}

const BUTTON = 'btn btn--xs btn--ghost-bordered';

export function LibraryLinkPanel({ actions, form, origin, source, sourceName }: LibraryLinkPanelProps) {
  const [isNaming, setIsNaming] = useState(false);
  const chatText = form.draft.systemPrompt;
  const hasText = chatText.trim().length > 0;
  const status = deriveLibraryLinkStatus(origin, chatText, source);
  const isConflict = actions.failedCommand?.kind === 'save-to-source' && isLibraryPromptConflict(actions.error);
  const libraryPrompt = source.kind === 'found' ? source.prompt : null;

  if (isNaming) {
    return (
      <SavePromptAsNewForm
        defaultName={libraryPromptCopyName(sourceName)}
        isPending={actions.isPending}
        onCancel={() => setIsNaming(false)}
        onSave={(name) => {
          actions.saveAsNew(name);
          setIsNaming(false);
        }}
      />
    );
  }

  const saveToSource = (
    <button
      className={BUTTON}
      disabled={actions.isPending || !hasText}
      key="save-to-source"
      onClick={() => actions.saveToSource({ overwrite: false })}
      title={hasText ? `Записать текст из чата в «${sourceName}»` : 'Промпт пуст — сохранять нечего'}
      type="button"
    >
      Сохранить в библиотеку
    </button>
  );
  const saveAsNew = (
    <button
      className={BUTTON}
      disabled={actions.isPending || !hasText}
      key="save-as-new"
      onClick={() => {
        actions.resetError();
        setIsNaming(true);
      }}
      type="button"
    >
      Сохранить как новый
    </button>
  );
  const dropEdits = (
    <button
      className={BUTTON}
      disabled={actions.isPending}
      key="drop-edits"
      onClick={() => form.replaceSystemPrompt(origin.baselineText, origin)}
      title="Вернуть текст, который чат взял из библиотеки"
      type="button"
    >
      Отменить правки
    </button>
  );
  const takeFromLibrary = (label: string) =>
    libraryPrompt ? (
      <button
        className={BUTTON}
        disabled={actions.isPending}
        key="take-from-library"
        onClick={() =>
          form.replaceSystemPrompt(libraryPrompt.text, {
            baselineRevision: libraryPrompt.revision,
            baselineText: libraryPrompt.text,
            promptId: origin.promptId,
          })
        }
        title="Заменить текст в чате версией из библиотеки"
        type="button"
      >
        {label}
      </button>
    ) : null;

  if (isConflict) {
    return (
      <div className="alert alert--warn col gap-8" role="alert" style={{ borderRadius: 8, fontSize: 'var(--fz-2xs)' }}>
        <span>
          «{sourceName}» в библиотеке изменился с тех пор, как чат взял копию. Перезаписать его текстом из чата?
        </span>
        <div className="row gap-6" style={{ flexWrap: 'wrap' }}>
          <button
            className={BUTTON}
            disabled={actions.isPending}
            onClick={() => actions.saveToSource({ overwrite: true })}
            type="button"
          >
            Перезаписать библиотеку
          </button>
          {saveAsNew}
          <button className={BUTTON} disabled={actions.isPending} onClick={actions.resetError} type="button">
            Отмена
          </button>
        </div>
      </div>
    );
  }

  let message: string;
  let buttons: ReactNode[] = [];
  switch (status.kind) {
    case 'checking':
      message = `Копия промпта «${sourceName}». Проверяем библиотеку…`;
      break;
    case 'in-sync':
      message = `Копия промпта «${sourceName}» из библиотеки.`;
      break;
    case 'edited':
      message = `Изменён в этом чате — «${sourceName}» в библиотеке не тронут.`;
      buttons = [status.canSaveToSource ? saveToSource : null, saveAsNew, dropEdits];
      break;
    case 'library-changed':
      message = `В библиотеке новая версия «${sourceName}».`;
      buttons = [takeFromLibrary('Обновить из библиотеки')];
      break;
    case 'diverged':
      message = `Изменён и в этом чате, и в библиотеке («${sourceName}»).`;
      buttons = [status.canSaveToSource ? saveToSource : null, saveAsNew, takeFromLibrary('Взять из библиотеки')];
      break;
    case 'source-deleted':
      message = `«${sourceName}» удалён из библиотеки — у чата осталась своя копия.`;
      buttons = [saveAsNew, status.edited ? dropEdits : null];
      break;
    case 'unavailable':
      message = 'Не удалось проверить промпт в библиотеке.';
      buttons = [saveAsNew, status.edited ? dropEdits : null];
      break;
  }

  return (
    <div className="col gap-6" data-link-status={status.kind}>
      <span className="muted" role="status" style={{ fontSize: 'var(--fz-2xs)', lineHeight: 1.5 }}>
        {message}
      </span>
      {buttons.some((button) => button !== null) ? (
        <div className="row gap-6" style={{ flexWrap: 'wrap' }}>
          {buttons}
        </div>
      ) : null}
    </div>
  );
}
