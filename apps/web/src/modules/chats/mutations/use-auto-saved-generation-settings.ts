import type { ChatGenerationSettingsDto, ChatSystemPromptOriginDto } from '@immersion/contracts/chats';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import {
  createEmptySamplingDraft,
  parseSamplingDraft,
  type SamplingOverrideErrors,
  type SamplingOverrideKey,
  type SamplingOverridesDraft,
  samplingDraftsEqual,
  toSamplingDraft,
} from '../view-models/sampling-overrides';
import { type SystemPromptDraft, systemPromptMode } from '../view-models/system-prompt-link';
import { useUpdateChatGenerationSettings } from './use-update-chat-generation-settings';

export const INHERIT_PRESET_VALUE = '';

const IMMEDIATE_DELAY_MS = 0;
const TYPING_DELAY_MS = 500;
const RETRY_WHILE_IN_FLIGHT_MS = 200;

export interface GenerationSettingsDraft {
  additionalInstructions: string;
  samplerPresetId: string;
  sampling: SamplingOverridesDraft;
  systemPrompt: string;
  systemPromptOrigin: ChatSystemPromptOriginDto | null;
}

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

function toDraft(generationSettings: ChatGenerationSettingsDto): GenerationSettingsDraft {
  return {
    additionalInstructions: generationSettings.additionalInstructions ?? '',
    samplerPresetId: generationSettings.samplerPresetId ?? INHERIT_PRESET_VALUE,
    sampling: toSamplingDraft(generationSettings.sampling),
    systemPrompt: generationSettings.systemPrompt ?? '',
    systemPromptOrigin: generationSettings.systemPromptOrigin,
  };
}

function systemPromptsEqual(left: SystemPromptDraft, right: SystemPromptDraft): boolean {
  return left.systemPrompt === right.systemPrompt && originsEqual(left.systemPromptOrigin, right.systemPromptOrigin);
}

function originsEqual(left: ChatSystemPromptOriginDto | null, right: ChatSystemPromptOriginDto | null): boolean {
  if (left === null || right === null) return left === right;
  return (
    left.promptId === right.promptId &&
    left.baselineRevision === right.baselineRevision &&
    left.baselineText === right.baselineText
  );
}

function savedSystemPrompt(draft: GenerationSettingsDraft): string | null {
  if (draft.systemPromptOrigin !== null) return draft.systemPrompt;
  return draft.systemPrompt.trim().length > 0 ? draft.systemPrompt : null;
}

function draftsEqual(left: GenerationSettingsDraft, right: GenerationSettingsDraft): boolean {
  return (
    left.additionalInstructions === right.additionalInstructions &&
    left.samplerPresetId === right.samplerPresetId &&
    left.systemPrompt === right.systemPrompt &&
    originsEqual(left.systemPromptOrigin, right.systemPromptOrigin) &&
    samplingDraftsEqual(left.sampling, right.sampling)
  );
}

export function useAutoSavedGenerationSettings(
  chatId: string,
  generationSettings: ChatGenerationSettingsDto,
): AutoSavedGenerationSettings {
  const baseline = useMemo(() => toDraft(generationSettings), [generationSettings]);
  const [draft, setDraft] = useState<GenerationSettingsDraft>(baseline);
  const [syncedBaseline, setSyncedBaseline] = useState(baseline);
  const [errors, setErrors] = useState<SamplingOverrideErrors>({});
  const [pendingSave, setPendingSave] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef(false);
  const latestDraftRef = useRef(draft);
  const mutation = useUpdateChatGenerationSettings(chatId);

  const hasUnsavedEdits = pendingSave || inFlightRef.current;

  if (!draftsEqual(syncedBaseline, baseline) && !hasUnsavedEdits) {
    setSyncedBaseline(baseline);
    setDraft(baseline);
    setErrors({});
  }

  useLayoutEffect(() => {
    latestDraftRef.current = draft;
  });

  useEffect(
    () => () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    },
    [],
  );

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
        additionalInstructions: next.additionalInstructions.trim().length > 0 ? next.additionalInstructions : null,
        samplerPresetId: next.samplerPresetId === INHERIT_PRESET_VALUE ? null : next.samplerPresetId,
        sampling: parsedSampling.overrides,
        systemPrompt: savedSystemPrompt(next),
        systemPromptOrigin: next.systemPromptOrigin,
      },
      {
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
    latestDraftRef.current = next;
    setDraft(next);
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
    saveError: mutation.error ? getApiErrorMessage(mutation.error, 'Не удалось сохранить настройки чата.') : null,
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
      const latest = latestDraftRef.current;
      const stillOnSameSource =
        originsEqual(latest.systemPromptOrigin, startedFrom.systemPromptOrigin) &&
        systemPromptMode(latest) === systemPromptMode(startedFrom);
      if (!stillOnSameSource) return;
      schedule({ ...latest, systemPromptOrigin: origin }, IMMEDIATE_DELAY_MS);
    },
    replaceSystemPrompt: (text, origin, expected) => {
      const latest = latestDraftRef.current;
      if (expected && !systemPromptsEqual(latest, expected)) return;
      schedule({ ...latest, systemPrompt: text, systemPromptOrigin: origin }, IMMEDIATE_DELAY_MS);
    },
    setSystemPrompt: (value, options) => {
      schedule({ ...draft, systemPrompt: value }, options?.immediate ? IMMEDIATE_DELAY_MS : TYPING_DELAY_MS);
    },
  };
}
