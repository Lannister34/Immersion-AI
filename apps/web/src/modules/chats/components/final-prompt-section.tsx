import { useState } from 'react';

import { ChevronRightIcon } from '../../../shared/ui/icons';
import type { AutoSavedGenerationSettings } from '../mutations/use-auto-saved-generation-settings';
import { CHAT_TEXT_LIMITS } from '../view-models/chat-text-limits';
import { type SystemPromptMode, systemPromptMode, wouldLoseChatText } from '../view-models/system-prompt-link';
import { MarkDot } from './mark-dot';

const SOURCE_NOTES: Readonly<Record<SystemPromptMode, string>> = {
  constructor: 'собран автоматически — шаблон, персонаж, сценарий, лорбуки',
  library: 'копия промпта из библиотеки — уходит как есть',
  manual: 'переопределён вручную — собирается только из этого текста',
};

export interface FinalPromptSectionProps {
  assembledPrompt: string | undefined;
  form: AutoSavedGenerationSettings;
}

export function FinalPromptSection({ assembledPrompt, form }: FinalPromptSectionProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [rebuildAskedFor, setRebuildAskedFor] = useState<string | null>(null);
  const mode = systemPromptMode(form.draft);
  const isManual = mode !== 'constructor';
  const isLibrary = mode === 'library';
  const value = isManual ? form.draft.systemPrompt : (assembledPrompt ?? '');

  const asksBeforeRebuild = rebuildAskedFor === form.draft.systemPrompt && wouldLoseChatText(form.draft);

  const rebuild = () => {
    setRebuildAskedFor(null);
    form.replaceSystemPrompt('', null);
  };

  return (
    <div className="col gap-8" style={{ borderTop: '1px solid var(--hairline)', paddingTop: 14 }}>
      <button
        className="disclosure"
        data-open={isOpen ? 'true' : 'false'}
        data-overridden={isManual ? 'true' : 'false'}
        onClick={() => setIsOpen((current) => !current)}
        type="button"
      >
        <ChevronRightIcon className="chevron" size={13} />
        <span style={{ flex: 1, minWidth: 0 }}>
          <span className="row gap-6" style={{ alignItems: 'center' }}>
            <span style={{ fontSize: 'var(--fz-sm)', fontWeight: 600 }}>Итоговый промпт</span>
            {isManual ? <MarkDot title={isLibrary ? 'Взят из библиотеки' : 'Переопределён вручную'} /> : null}
          </span>
          <span style={{ color: 'var(--muted-dim)', display: 'block', fontSize: 'var(--fz-2xs)' }}>
            {SOURCE_NOTES[mode]}
          </span>
        </span>
      </button>
      {isOpen ? (
        <>
          <p className="muted" style={{ fontSize: 'var(--fz-2xs)', lineHeight: 1.5, margin: 0 }}>
            Это то, что уходит в модель. Если начать правку — промпт перестанет собираться и всё выше перестанет на него
            влиять.
          </p>
          {isManual ? (
            <div
              className="row gap-8"
              style={{
                alignItems: 'center',
                background: 'var(--warn-soft)',
                borderRadius: 8,
                color: 'var(--warn)',
                fontSize: 'var(--fz-2xs)',
                lineHeight: 1.5,
                padding: '8px 10px',
              }}
            >
              <span style={{ flex: 1 }}>
                {isLibrary
                  ? 'Промпт взят из библиотеки: персонаж, сценарий и лорбуки в него не подставляются.'
                  : 'Промпт переопределён вручную: персонаж, сценарий и лорбуки в него больше не подставляются.'}
              </span>
              <button
                className="btn btn--xs btn--ghost-bordered"
                disabled={asksBeforeRebuild}
                onClick={() => {
                  if (wouldLoseChatText(form.draft)) setRebuildAskedFor(form.draft.systemPrompt);
                  else rebuild();
                }}
                style={{ flex: 'none' }}
                type="button"
              >
                Собрать заново
              </button>
            </div>
          ) : null}
          {isManual && asksBeforeRebuild ? (
            <div
              className="alert alert--warn col gap-8"
              role="alert"
              style={{ borderRadius: 8, fontSize: 'var(--fz-2xs)' }}
            >
              <span>Текст промпта в этом чате пропадёт, промпт снова соберёт конструктор.</span>
              <div className="row gap-6">
                <button className="btn btn--xs btn--ghost-bordered" onClick={rebuild} type="button">
                  Собрать заново
                </button>
                <button
                  className="btn btn--xs btn--ghost-bordered"
                  onClick={() => setRebuildAskedFor(null)}
                  type="button"
                >
                  Отмена
                </button>
              </div>
            </div>
          ) : null}
          <textarea
            autoComplete="off"
            aria-label="Итоговый промпт"
            className="textarea mono context-tab__final-prompt"
            maxLength={CHAT_TEXT_LIMITS.systemPrompt}
            onChange={(event) => {
              const { value: next } = event.currentTarget;
              form.setSystemPrompt(next);
            }}
            placeholder="Промпт пуст: в свободном чате без персонажа и шаблона системного сообщения нет. Начните печатать, чтобы задать свой."
            rows={14}
            value={value}
          />
        </>
      ) : null}
    </div>
  );
}
