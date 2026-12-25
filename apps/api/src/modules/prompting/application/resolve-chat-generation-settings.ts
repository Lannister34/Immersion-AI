import type { ChatGenerationSettingsDto } from '@immersion/contracts/chats';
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
  modelBindingPresetId: string | null;
  modelName: string | null;
  samplerPreset: SamplerPresetSummary;
  samplerPresetSource: ChatSamplerPresetSource;
  sampling: SamplingParameters;
}

export class InvalidChatGenerationSettingsResolutionError extends Error {
  constructor(readonly samplerPresetId: string) {
    super(`Предустановка, выбранная для чата, не найдена: ${samplerPresetId}`);
    this.name = 'InvalidChatGenerationSettingsResolutionError';
  }
}

interface ChatSamplerPresetResolution {
  ignoredChatSamplerPresetId: string | null;
  modelBindingPresetId: string | null;
  preset: SamplerPresetSummary;
  source: ChatSamplerPresetSource;
}

function resolveSamplerPreset(
  settings: SettingsOverviewResponse,
  modelName: string | null,
  { samplerPresetId }: ChatGenerationSettingsDto,
): ChatSamplerPresetResolution {
  if (!samplerPresetId) {
    return {
      ...resolveSamplerPresetForModel(settings.sampler, modelName),
      ignoredChatSamplerPresetId: samplerPresetId,
    };
  }

  const chatPreset = settings.sampler.presets.find((preset) => preset.id === samplerPresetId);

  if (!chatPreset) {
    throw new InvalidChatGenerationSettingsResolutionError(samplerPresetId);
  }

  return {
    ignoredChatSamplerPresetId: null,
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
  const presetResolution = resolveSamplerPreset(settings, modelName, chatGenerationSettings);
  const { appliedOverrides, sampling } = mergeSamplingOverrides(
    presetResolution.preset,
    chatGenerationSettings.sampling,
  );

  return {
    appliedChatOverrides: appliedOverrides,
    ignoredChatSamplerPresetId: presetResolution.ignoredChatSamplerPresetId,
    modelBindingPresetId: presetResolution.modelBindingPresetId,
    modelName: modelName?.trim() || null,
    samplerPreset: presetResolution.preset,
    samplerPresetSource: presetResolution.source,
    sampling,
  };
}
