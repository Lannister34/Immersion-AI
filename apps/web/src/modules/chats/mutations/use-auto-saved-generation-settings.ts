import type { ChatGenerationSettingsDto, ChatSystemPromptOriginDto } from '@immersion/contracts/chats';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { useChatDraftSelection } from '../drafts/use-chat-draft-selection';
import {
  type GenerationSettingsDraft,
  generationSettingsDraftsEqual,
  toGenerationSettingsCommand,
  toGenerationSettingsDraft,
} from '../view-models/generation-settings-draft';
import {
  type GenerationSettingsEdit,
  rebaseGenerationSettingsEdit,
  restartGenerationSettingsEdit,
} from '../view-models/generation-settings-edit';
import { INHERITED_SAMPLER_PRESET, type SamplerPresetChoice } from '../view-models/sampler-preset-choice';
import {
  createEmptySamplingDraft,
  parseSamplingDraft,
  type SamplingOverrideErrors,
  type SamplingOverrideKey,
} from '../view-models/sampling-overrides';
import {
  relinkSystemPromptChoice,
  type SystemPromptChoice,
  systemPromptChoicesEqual,
  systemPromptInEffect,
  withSystemPromptText,
} from '../view-models/system-prompt-choice';
import { useUpdateChatGenerationSettings } from './use-update-chat-generation-settings';

const IMMEDIATE_DELAY_MS = 0;
const TYPING_DELAY_MS = 500;
const RETRY_WHILE_IN_FLIGHT_MS = 200;

export interface AutoSavedGenerationSettings {
  adoptSamplerPreset: (presetId: string) => void;
  draft: GenerationSettingsDraft;
  errors: SamplingOverrideErrors;
  promptInEffect: SystemPromptChoice;
  resetModelOverrides: () => void;
  saveError: string | null;
  setAdditionalInstructions: (value: string) => void;
  setSampling: (key: SamplingOverrideKey, value: string, options?: { immediate?: boolean }) => void;
  setSamplerPreset: (preset: SamplerPresetChoice) => void;
  relinkSystemPrompt: (origin: ChatSystemPromptOriginDto, startedFrom: SystemPromptChoice) => void;
  replaceSystemPrompt: (prompt: SystemPromptChoice, expected?: SystemPromptChoice) => void;
  setSystemPrompt: (value: string, options?: { immediate?: boolean }) => void;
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
  const latestBaselineRef = useRef(baseline);
  const syncedBaselineRef = useRef(syncedBaseline);
  const mutation = useUpdateChatGenerationSettings(chatId);

  const { draft } = edit;
  const hasUnsavedEdits = pendingSave || inFlightRef.current;

  if (!generationSettingsDraftsEqual(syncedBaseline, baseline) && !hasUnsavedEdits) {
    setSyncedBaseline(baseline);
    if (refusedSettings === null) {
      setEdit(restartGenerationSettingsEdit(edit, baseline));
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
    latestBaselineRef.current = baseline;
    syncedBaselineRef.current = syncedBaseline;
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

  const markBaselineSynced = () => {
    syncedBaselineRef.current = latestBaselineRef.current;
    setSyncedBaseline(latestBaselineRef.current);
  };

  const takeSettingsSavedElsewhere = () => {
    if (generationSettingsDraftsEqual(syncedBaselineRef.current, latestBaselineRef.current)) return;
    markBaselineSynced();
    replaceEdit(rebaseGenerationSettingsEdit(latestEditRef.current, latestBaselineRef.current));
  };

  const commit = () => {
    if (inFlightRef.current) {
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        commit();
      }, RETRY_WHILE_IN_FLIGHT_MS);
      return;
    }

    takeSettingsSavedElsewhere();
    const latest = latestEditRef.current;
    const parsedSampling = parseSamplingDraft(latest.draft.sampling);

    if (!parsedSampling.overrides) {
      setErrors(parsedSampling.errors);
      setPendingSave(false);
      return;
    }

    setErrors({});
    inFlightRef.current = true;
    mutation.mutate(
      {
        command: toGenerationSettingsCommand({
          draft: latest.draft,
          sampling: parsedSampling.overrides,
          savedPrompt: latest.base.prompt,
        }),
        edit: latest,
      },
      {
        onSuccess: (session) => {
          markBaselineSynced();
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
      commit();
    }, delay);
  };

  return {
    adoptSamplerPreset: (presetId) => {
      schedule(
        { ...draft, preset: { kind: 'pinned', presetId }, sampling: createEmptySamplingDraft() },
        IMMEDIATE_DELAY_MS,
      );
    },
    draft,
    errors,
    promptInEffect: systemPromptInEffect(draft.prompt, edit.base.prompt),
    resetModelOverrides: () => {
      schedule(
        { ...draft, preset: INHERITED_SAMPLER_PRESET, sampling: createEmptySamplingDraft() },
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
    setSamplerPreset: (preset) => {
      schedule({ ...draft, preset }, IMMEDIATE_DELAY_MS);
    },
    relinkSystemPrompt: (origin, startedFrom) => {
      const latest = latestEditRef.current.draft;
      const prompt = relinkSystemPromptChoice(latest.prompt, startedFrom, origin);
      if (prompt !== latest.prompt) schedule({ ...latest, prompt }, IMMEDIATE_DELAY_MS);
    },
    replaceSystemPrompt: (prompt, expected) => {
      const latest = latestEditRef.current.draft;
      if (expected && !systemPromptChoicesEqual(latest.prompt, expected)) return;
      schedule({ ...latest, prompt }, IMMEDIATE_DELAY_MS);
    },
    setSystemPrompt: (value, options) => {
      schedule(
        { ...draft, prompt: withSystemPromptText(draft.prompt, value) },
        options?.immediate ? IMMEDIATE_DELAY_MS : TYPING_DELAY_MS,
      );
    },
  };
}
