import { TEMPLATE_VARIABLE_ALIASES } from '@immersion/contracts/templates';
import { useState } from 'react';

import { ChevronRightIcon } from '../../../shared/ui/icons';
import { TemplateTextarea } from '../../../shared/ui/template-textarea';
import type { AutoSavedGenerationSettings } from '../mutations/use-auto-saved-generation-settings';
import { CHAT_TEXT_LIMITS } from '../view-models/chat-text-limits';
import {
  CONSTRUCTOR_SYSTEM_PROMPT,
  isEmptiedManualPrompt,
  type SystemPromptChoice,
  systemPromptText,
  wouldLoseChatText,
} from '../view-models/system-prompt-choice';
import { MarkDot } from './mark-dot';

const SOURCE_NOTES: Readonly<Record<SystemPromptChoice['kind'], string>> = {
  constructor: 'собран автоматически — шаблон, персонаж, сценарий, лорбуки',
  library: 'копия промпта из библиотеки — собирается только из этого текста',
  manual: 'переопределён вручную — собирается только из этого текста',
};

const OVERRIDE_TEXTS: Readonly<Record<Exclude<SystemPromptChoice['kind'], 'constructor'>, string>> = {
  library:
    'Промпт взят из библиотеки: лорбуки в него не подставляются, персонаж и сценарий — только через переменные. В чате без персонажа и сценария подставляется только {{user}}.',
  manual:
    'Промпт переопределён вручную: лорбуки в него больше не подставляются, персонаж и сценарий — только через переменные. В чате без персонажа и сценария подставляется только {{user}}.',
};

const NO_PROMPT_PLACEHOLDER =
  'Промпт пуст: в свободном чате без персонажа и шаблона системного сообщения нет. Начните печатать, чтобы задать свой.';
const EMPTIED_PLACEHOLDER = 'Введите текст промпта.';
const EMPTIED_NOTE = 'свой текст ещё не введён';
const EMPTIED_HINT = 'Промпт сохранится, когда в нём появится текст';

export interface FinalPromptSectionProps {
  assembledPrompt: string | undefined;
  form: AutoSavedGenerationSettings;
}

export function FinalPromptSection({ assembledPrompt, form }: FinalPromptSectionProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [rebuildAskedFor, setRebuildAskedFor] = useState<string | null>(null);
  const { prompt } = form.draft;
  const text = systemPromptText(prompt);
  const isEmptied = isEmptiedManualPrompt(prompt);
  const asksBeforeRebuild = rebuildAskedFor === text && wouldLoseChatText(prompt);

  const rebuild = () => {
    setRebuildAskedFor(null);
    form.replaceSystemPrompt(CONSTRUCTOR_SYSTEM_PROMPT);
  };

  return (
    <div className="col gap-8 rp__section">
      <button
        className="disclosure"
        data-open={isOpen ? 'true' : 'false'}
        data-overridden={prompt.kind === 'constructor' ? 'false' : 'true'}
        onClick={() => setIsOpen((current) => !current)}
        type="button"
      >
        <ChevronRightIcon className="chevron" size={13} />
        <span className="fill">
          <span className="row gap-6">
            <span className="rp__section-title">Итоговый промпт</span>
            {prompt.kind === 'constructor' ? null : (
              <MarkDot title={prompt.kind === 'library' ? 'Взят из библиотеки' : 'Переопределён вручную'} />
            )}
          </span>
          <span className="dim disclosure__note">{isEmptied ? EMPTIED_NOTE : SOURCE_NOTES[prompt.kind]}</span>
        </span>
      </button>
      {isOpen ? (
        <>
          <p className="muted rp__help">
            Это то, что уходит в модель. Если начать правку — промпт перестанет собираться и всё выше перестанет на него
            влиять.
          </p>
          {prompt.kind === 'constructor' ? null : (
            <div className="row gap-8 context-tab__override">
              <span className="context-tab__override-text">
                {isEmptied ? EMPTIED_HINT : OVERRIDE_TEXTS[prompt.kind]}
              </span>
              <button
                className="btn btn--xs btn--ghost-bordered context-tab__override-reset"
                disabled={asksBeforeRebuild}
                onClick={() => {
                  if (wouldLoseChatText(prompt)) setRebuildAskedFor(text);
                  else rebuild();
                }}
                type="button"
              >
                Собрать заново
              </button>
            </div>
          )}
          {asksBeforeRebuild ? (
            <div className="alert alert--warn col gap-8 rp__confirm" role="alert">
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
          <TemplateTextarea
            aria-label="Итоговый промпт"
            className="mono context-tab__final-prompt"
            maxLength={CHAT_TEXT_LIMITS.systemPrompt}
            onChange={form.setSystemPrompt}
            placeholder={isEmptied ? EMPTIED_PLACEHOLDER : NO_PROMPT_PLACEHOLDER}
            rows={14}
            value={prompt.kind === 'constructor' ? (assembledPrompt ?? '') : text}
            variables={prompt.kind === 'constructor' ? [] : TEMPLATE_VARIABLE_ALIASES}
          />
        </>
      ) : null}
    </div>
  );
}
