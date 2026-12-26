import type { ChatGenerationSettingsDto } from '@immersion/contracts/chats';
import type { InheritedSamplerPreset } from '@immersion/contracts/generation';
import type {
  SamplerPresetSummary,
  SamplingOverrideFlags,
  SamplingParameters,
  SettingsOverviewResponse,
} from '@immersion/contracts/settings';

import { resolveSamplerPresetForModel, type SamplerPresetResolution } from '../../settings/index.js';
import { mergeSamplingOverrides } from './merge-sampling-overrides.js';

type ChatSamplerPresetSource = SamplerPresetResolution['source'] | 'chat_preset';

export interface ResolvedChatGenerationSettings {
  appliedChatOverrides: SamplingOverrideFlags;
  ignoredChatSamplerPresetId: string | null;
  inheritedSamplerPreset: InheritedSamplerPreset;
  modelBindingPresetId: string | null;
  modelName: string | null;
  samplerPreset: SamplerPresetSummary;
  samplerPresetSource: ChatSamplerPresetSource;
  sampling: SamplingParameters;
}

interface ChatSamplerPresetResolution {
  ignoredChatSamplerPresetId: string | null;
  inherited: SamplerPresetResolution;
  modelBindingPresetId: string | null;
  preset: SamplerPresetSummary;
  source: ChatSamplerPresetSource;
}

function resolveSamplerPreset(
  settings: SettingsOverviewResponse,
  modelName: string | null,
  { samplerPresetId }: ChatGenerationSettingsDto,
): ChatSamplerPresetResolution {
  const inherited = resolveSamplerPresetForModel(settings.sampler, modelName);
  const chatPreset = settings.sampler.presets.find((preset) => preset.id === samplerPresetId);

  if (!chatPreset) {
    return {
      ...inherited,
      ignoredChatSamplerPresetId: samplerPresetId,
      inherited,
    };
  }

  return {
    ignoredChatSamplerPresetId: null,
    inherited,
    modelBindingPresetId: null,
    preset: chatPreset,
    source: 'chat_preset',
  };
}

export function resolveChatGenerationSettings(
  settings: SettingsOverviewResponse,
  modelName: string | null,
  chatGenerationSettings: ChatGenerationSettingsDto,
): ResolvedChatGenerationSettings {
  const { inherited, ...presetResolution } = resolveSamplerPreset(settings, modelName, chatGenerationSettings);
  const { appliedOverrides, sampling } = mergeSamplingOverrides(
    presetResolution.preset,
    chatGenerationSettings.sampling,
  );

  return {
    appliedChatOverrides: appliedOverrides,
    ignoredChatSamplerPresetId: presetResolution.ignoredChatSamplerPresetId,
    inheritedSamplerPreset: { id: inherited.preset.id, source: inherited.source },
    modelBindingPresetId: presetResolution.modelBindingPresetId,
    modelName: modelName?.trim() || null,
    samplerPreset: presetResolution.preset,
    samplerPresetSource: presetResolution.source,
    sampling,
  };
}
