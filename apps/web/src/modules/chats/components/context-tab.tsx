import type { AutoSavedGenerationSettings } from '../mutations/use-auto-saved-generation-settings';
import type { WorldNotesEditor } from '../mutations/use-world-notes-editor';
import { CHAT_TEXT_LIMITS } from '../view-models/chat-text-limits';
import { systemPromptMode } from '../view-models/system-prompt-link';
import { ChatBindings, type ChatBindingsProps } from './chat-bindings';
import { FinalPromptSection } from './final-prompt-section';
import { MarkDot } from './mark-dot';
import { SaveErrorLine } from './save-error-line';
import { SystemPromptSource } from './system-prompt-source';
import { WorldNotesSection } from './world-notes-section';

export interface ContextTabProps extends ChatBindingsProps {
  assembledPrompt: string | undefined;
  form: AutoSavedGenerationSettings;
  worldNotes: WorldNotesEditor;
}

export function ContextTab({
  assembledPrompt,
  characterAvatarUrl,
  characterId,
  characterName,
  form,
  lorebookIds,
  scenarioName,
  worldNotes,
}: ContextTabProps) {
  const hasInstructions = form.draft.additionalInstructions.trim().length > 0;
  const promptMode = systemPromptMode(form.draft);

  return (
    <div className="col gap-16 rp__content">
      <ChatBindings
        characterAvatarUrl={characterAvatarUrl}
        characterId={characterId}
        characterName={characterName}
        lorebookIds={lorebookIds}
        scenarioName={scenarioName}
      />

      <SystemPromptSource form={form} worldNotes={worldNotes} />

      <div className="col gap-6">
        <label className="row gap-6" htmlFor="chat-additional-instructions">
          <span className="rp__section-title">Дополнительные инструкции</span>
          {hasInstructions ? <MarkDot title="Заданы для этого чата" /> : null}
        </label>
        <span className="muted rp__help">Добавляются к промпту в конце — не заменяют ни персонажа, ни сценарий.</span>
        <textarea
          autoComplete="off"
          className="textarea context-tab__instructions"
          id="chat-additional-instructions"
          maxLength={CHAT_TEXT_LIMITS.additionalInstructions}
          onChange={(event) => {
            const { value } = event.currentTarget;
            form.setAdditionalInstructions(value);
          }}
          placeholder="Например: усилить описания насилия, дракон отвечает коротко и без вежливости."
          rows={4}
          value={form.draft.additionalInstructions}
        />
        {hasInstructions && promptMode !== 'constructor' ? (
          <span className="context-tab__unused-note">
            {promptMode === 'library'
              ? 'Сейчас не применяются: промпт взят из библиотеки.'
              : 'Сейчас не применяются: промпт переопределён вручную.'}
          </span>
        ) : null}
      </div>

      <WorldNotesSection editor={worldNotes} />
      <FinalPromptSection assembledPrompt={assembledPrompt} form={form} />
      <SaveErrorLine saveError={form.saveError} />
    </div>
  );
}
