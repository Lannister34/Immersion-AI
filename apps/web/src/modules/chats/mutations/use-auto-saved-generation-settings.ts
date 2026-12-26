import type { ChatGenerationSettingsDto, ChatSystemPromptOriginDto } from '@immersion/contracts/chats';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { useChatDraftSelection } from '../drafts/use-chat-draft-selection';
import {
  type GenerationSettingsDraft,
  generationSettingsDraftsEqual,
  INHERIT_PRESET_VALUE,
  toGenerationSettingsDraft,
} from '../view-models/generation-settings-draft';
import { type GenerationSettingsEdit, rebaseGenerationSettingsEdit } from '../view-models/generation-settings-edit';
import {
  createEmptySamplingDraft,
  parseSamplingDraft,
  type SamplingOverrideErrors,
  type SamplingOverrideKey,
} from '../view-models/sampling-overrides';
import {
  type SystemPromptDraft,
  systemPromptDraftsEqual,
  systemPromptMode,
  systemPromptOriginsEqual,
} from '../view-models/system-prompt-link';
import { useUpdateChatGenerationSettings } from './use-update-chat-generation-settings';

const IMMEDIATE_DELAY_MS = 0;
const TYPING_DELAY_MS = 500;
const RETRY_WHILE_IN_FLIGHT_MS = 200;

export interface AutoSavedGenerationSettings {
  adoptSamplerPreset: (presetId: string) => void;
  draft: GenerationSettingsDraft;
  errors: SamplingOverrideErrors;
  resetModelOverrides: () => void;
  saveError: string | null;
  setAdditionalInstructions: (value: string) => void;
  setSampling: (key: SamplingOverrideKey, value: string, options?: { immediate?: boolean }) => void;
  setSamplerPresetId: (presetId: string) => void;
  relinkSystemPrompt: (origin: ChatSystemPromptOriginDto, startedFrom: SystemPromptDraft) => void;
  replaceSystemPrompt: (text: string, origin: ChatSystemPromptOriginDto | null, expected?: SystemPromptDraft) => void;
  setSystemPrompt: (value: string, options?: { immediate?: boolean }) => void;
}

function savedSystemPrompt(draft: GenerationSettingsDraft): string | null {
  if (draft.systemPromptOrigin !== null) return draft.systemPrompt;
  return draft.systemPrompt.trim().length > 0 ? draft.systemPrompt : null;
}

export function useAutoSavedGenerationSettings(
  chatId: string,
  generationSettings: ChatGenerationSettingsDto,
): AutoSavedGenerationSettings {
  const refusedSettings = useChatDraftSelection(chatId, (chatDraft) => chatDraft.refusedSettings);
  const baseline = useMemo(() => toGenerationSettingsDraft(generationSettings), [generationSettings]);
  const [edit, setEdit] = useState<GenerationSettingsEdit>(() =>
    refusedSettings === null
      ? { base: baseline, draft: baseline }
      : rebaseGenerationSettingsEdit(refusedSettings, baseline),
  );
  const [syncedBaseline, setSyncedBaseline] = useState(baseline);
  const [syncedRefusal, setSyncedRefusal] = useState(refusedSettings);
  const [errors, setErrors] = useState<SamplingOverrideErrors>({});
  const [pendingSave, setPendingSave] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef(false);
  const latestEditRef = useRef(edit);
  const mutation = useUpdateChatGenerationSettings(chatId);

  const { draft } = edit;
  const hasUnsavedEdits = pendingSave || inFlightRef.current;

  if (!generationSettingsDraftsEqual(syncedBaseline, baseline) && !hasUnsavedEdits) {
    setSyncedBaseline(baseline);
    if (refusedSettings === null) {
      setEdit({ base: baseline, draft: baseline });
      setErrors({});
    } else {
      setEdit(rebaseGenerationSettingsEdit(edit, baseline));
    }
  }

  if (refusedSettings !== syncedRefusal && !hasUnsavedEdits) {
    setSyncedRefusal(refusedSettings);
    if (refusedSettings !== null && generationSettingsDraftsEqual(edit.draft, edit.base)) {
      setEdit(rebaseGenerationSettingsEdit(refusedSettings, baseline));
    }
  }

  useLayoutEffect(() => {
    latestEditRef.current = edit;
  });

  useEffect(
    () => () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    },
    [],
  );

  const replaceEdit = (next: GenerationSettingsEdit) => {
    latestEditRef.current = next;
    setEdit(next);
  };

  const commit = (next: GenerationSettingsDraft) => {
    if (inFlightRef.current) {
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        commit(next);
      }, RETRY_WHILE_IN_FLIGHT_MS);
      return;
    }

    const parsedSampling = parseSamplingDraft(next.sampling);

    if (!parsedSampling.overrides) {
      setErrors(parsedSampling.errors);
      setPendingSave(false);
      return;
    }

    setErrors({});
    inFlightRef.current = true;
    mutation.mutate(
      {
        command: {
          additionalInstructions: next.additionalInstructions.trim().length > 0 ? next.additionalInstructions : null,
          samplerPresetId: next.samplerPresetId === INHERIT_PRESET_VALUE ? null : next.samplerPresetId,
          sampling: parsedSampling.overrides,
          systemPrompt: savedSystemPrompt(next),
          systemPromptOrigin: next.systemPromptOrigin,
        },
        edit: { base: latestEditRef.current.base, draft: next },
      },
      {
        onSuccess: (session) => {
          replaceEdit({ ...latestEditRef.current, base: toGenerationSettingsDraft(session.generationSettings) });
        },
        onSettled: () => {
          inFlightRef.current = false;
          if (!timerRef.current) {
            setPendingSave(false);
          }
        },
      },
    );
  };

  const schedule = (next: GenerationSettingsDraft, delay: number) => {
    replaceEdit({ ...latestEditRef.current, draft: next });
    setPendingSave(true);

    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }

    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      commit(next);
    }, delay);
  };

  return {
    adoptSamplerPreset: (presetId) => {
      schedule({ ...draft, samplerPresetId: presetId, sampling: createEmptySamplingDraft() }, IMMEDIATE_DELAY_MS);
    },
    draft,
    errors,
    resetModelOverrides: () => {
      schedule(
        { ...draft, samplerPresetId: INHERIT_PRESET_VALUE, sampling: createEmptySamplingDraft() },
        IMMEDIATE_DELAY_MS,
      );
    },
    saveError: refusedSettings?.message ?? null,
    setAdditionalInstructions: (value) => {
      schedule({ ...draft, additionalInstructions: value }, TYPING_DELAY_MS);
    },
    setSampling: (key, value, options) => {
      schedule(
        { ...draft, sampling: { ...draft.sampling, [key]: value } },
        options?.immediate ? IMMEDIATE_DELAY_MS : TYPING_DELAY_MS,
      );
    },
    setSamplerPresetId: (presetId) => {
      schedule({ ...draft, samplerPresetId: presetId }, IMMEDIATE_DELAY_MS);
    },
    relinkSystemPrompt: (origin, startedFrom) => {
      const latest = latestEditRef.current.draft;
      const stillOnSameSource =
        systemPromptOriginsEqual(latest.systemPromptOrigin, startedFrom.systemPromptOrigin) &&
        systemPromptMode(latest) === systemPromptMode(startedFrom);
      if (!stillOnSameSource) return;
      schedule({ ...latest, systemPromptOrigin: origin }, IMMEDIATE_DELAY_MS);
    },
    replaceSystemPrompt: (text, origin, expected) => {
      const latest = latestEditRef.current.draft;
      if (expected && !systemPromptDraftsEqual(latest, expected)) return;
      schedule({ ...latest, systemPrompt: text, systemPromptOrigin: origin }, IMMEDIATE_DELAY_MS);
    },
    setSystemPrompt: (value, options) => {
      schedule({ ...draft, systemPrompt: value }, options?.immediate ? IMMEDIATE_DELAY_MS : TYPING_DELAY_MS);
    },
  };
}
