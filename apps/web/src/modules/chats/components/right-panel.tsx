import type { ChatGenerationSettingsDto } from '@immersion/contracts/chats';
import type { InheritedSamplerPreset } from '@immersion/contracts/generation';
import type { SettingsOverviewResponse } from '@immersion/contracts/settings';

import { XIcon } from '../../../shared/ui/icons';
import { useAutoSavedGenerationSettings } from '../mutations/use-auto-saved-generation-settings';
import type { WorldNotesEditor } from '../mutations/use-world-notes-editor';
import type { ChatPanelTab } from '../store/create-chat-panel-store';
import { isContextDraftSaved } from '../view-models/context-draft-saved';
import type { InheritedSampling } from '../view-models/sampling-overrides';
import { ContextTab } from './context-tab';
import { MarkDot } from './mark-dot';
import { ModelTab } from './model-tab';
import { PanelResizeHandle } from './panel-resize-handle';
import type { PendingContextNoticeProps } from './pending-context-notice';

export interface RightPanelProps {
  assembledPrompt: string | undefined;
  characterAvatarUrl: string | null;
  characterId: string | null;
  characterName: string | null;
  chatId: string;
  effectiveSampling?: InheritedSampling | undefined;
  generationSettings: ChatGenerationSettingsDto;
  ignoredPresetId: string | null;
  inheritedPreset: InheritedSamplerPreset | undefined;
  lorebookIds: string[];
  onClose: () => void;
  onTabChange: (tab: ChatPanelTab) => void;
  pendingContext?: Omit<PendingContextNoticeProps, 'isDraftSaved'> | null;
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
  ignoredPresetId,
  inheritedPreset,
  lorebookIds,
  onClose,
  onTabChange,
  pendingContext = null,
  scenarioName,
  settingsOverview,
  tab,
  worldNotes,
}: RightPanelProps) {
  const form = useAutoSavedGenerationSettings(chatId, generationSettings);
  const hasContextOverride =
    form.promptInEffect.kind !== 'constructor' || form.draft.additionalInstructions.trim().length > 0;

  return (
    <aside className="rp">
      <div className="rp__head">
        <strong className="rp__title">Настройки чата</strong>
        <div className="row gap-4">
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
            ignoredPresetId={ignoredPresetId}
            inheritedPreset={inheritedPreset}
            isContextDraftSaved={isContextDraftSaved(form.draft, generationSettings)}
            pendingContext={pendingContext}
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
