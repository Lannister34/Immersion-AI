import type { ChatGenerationSettingsDto } from '@immersion/contracts/chats';
import type { SettingsOverviewResponse } from '@immersion/contracts/settings';

import { XIcon } from '../../../shared/ui/icons';
import { useAutoSavedGenerationSettings } from '../mutations/use-auto-saved-generation-settings';
import type { WorldNotesEditor } from '../mutations/use-world-notes-editor';
import type { ChatPanelTab } from '../store/create-chat-panel-store';
import { isContextDraftSaved } from '../view-models/context-draft-saved';
import type { PendingRuntimeContext } from '../view-models/pending-runtime-context';
import type { InheritedSampling } from '../view-models/sampling-overrides';
import { systemPromptMode } from '../view-models/system-prompt-link';
import { ContextTab } from './context-tab';
import { MarkDot } from './mark-dot';
import { ModelTab } from './model-tab';
import { PanelResizeHandle } from './panel-resize-handle';

export interface RightPanelProps {
  assembledPrompt: string | undefined;
  characterAvatarUrl: string | null;
  characterId: string | null;
  characterName: string | null;
  chatId: string;
  effectiveSampling?: InheritedSampling | undefined;
  generationSettings: ChatGenerationSettingsDto;
  lorebookIds: string[];
  modelBindingPresetId: string | null;
  onClose: () => void;
  onTabChange: (tab: ChatPanelTab) => void;
  pendingRuntimeContext?: PendingRuntimeContext | null;
  scenarioName: string | null;
  settingsOverview?: SettingsOverviewResponse | undefined;
  tab: ChatPanelTab;
  worldNotes: WorldNotesEditor;
}

const TABS: { id: ChatPanelTab; label: string }[] = [
  { id: 'model', label: 'Модель' },
  { id: 'context', label: 'Контекст' },
];

export function RightPanel({
  assembledPrompt,
  characterAvatarUrl,
  characterId,
  characterName,
  chatId,
  effectiveSampling,
  generationSettings,
  lorebookIds,
  modelBindingPresetId,
  onClose,
  onTabChange,
  pendingRuntimeContext = null,
  scenarioName,
  settingsOverview,
  tab,
  worldNotes,
}: RightPanelProps) {
  const form = useAutoSavedGenerationSettings(chatId, generationSettings);
  const hasContextOverride =
    systemPromptMode(form.draft) !== 'constructor' || form.draft.additionalInstructions.trim().length > 0;

  return (
    <aside className="rp">
      <div className="rp__head">
        <strong style={{ fontSize: 'var(--fz-md)' }}>Настройки чата</strong>
        <div className="row gap-4" style={{ alignItems: 'center' }}>
          <PanelResizeHandle />
          <button className="btn btn--icon" onClick={onClose} title="Скрыть панель" type="button">
            <XIcon size={14} />
          </button>
        </div>
      </div>
      <div className="rp__tabs">
        {TABS.map((item) => (
          <button
            className="rp__tab"
            data-active={tab === item.id ? 'true' : 'false'}
            key={item.id}
            onClick={() => onTabChange(item.id)}
            type="button"
          >
            {item.label}
            {item.id === 'context' && hasContextOverride ? <MarkDot title="В этом чате есть свой текст" /> : null}
          </button>
        ))}
      </div>
      <div className="rp__body">
        {tab === 'model' ? (
          <ModelTab
            effectiveSampling={effectiveSampling}
            form={form}
            isContextDraftSaved={isContextDraftSaved(form.draft, generationSettings)}
            modelBindingPresetId={modelBindingPresetId}
            pendingRuntimeContext={pendingRuntimeContext}
            settings={settingsOverview}
          />
        ) : (
          <ContextTab
            assembledPrompt={assembledPrompt}
            characterAvatarUrl={characterAvatarUrl}
            characterId={characterId}
            characterName={characterName}
            form={form}
            lorebookIds={lorebookIds}
            scenarioName={scenarioName}
            worldNotes={worldNotes}
          />
        )}
      </div>
    </aside>
  );
}
