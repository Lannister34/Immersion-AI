import type {
  CreateSamplerPresetCommand,
  DeleteSamplerPresetResponse,
  SamplerPresetMutationResponse,
  SetActiveSamplerPresetResponse,
  UpdateSamplerPresetCommand,
} from '@immersion/contracts/settings';
import { replyLimitExceedsContext } from '@immersion/domain/prompting';

import {
  addSamplerPreset,
  chooseSamplerPreset,
  getSamplerPreset,
  removeSamplerPreset,
  replaceSamplerPreset,
  type SamplerSettings,
} from '../domain/sampler-settings.js';
import { ReplyLimitExceedsContextError } from './reply-limit-exceeds-context-error.js';
import { generateUniquePresetId } from './sampler-preset-id.js';
import type { SamplerSettingsStore } from './sampler-settings-store.js';
import { toSettingsSamplerOverview } from './settings-sampler-overview.js';

export interface SamplerPresetMutationDependencies {
  readonly samplerSettings: Pick<SamplerSettingsStore, 'update'>;
}

function assertReplyLimitBelowContext(input: CreateSamplerPresetCommand | UpdateSamplerPresetCommand): void {
  const settings = { maxContextLength: input.maxContextLength, maxTokens: input.maxTokens };
  if (replyLimitExceedsContext(settings)) {
    throw new ReplyLimitExceedsContextError(settings);
  }
}

function toMutationResponse(settings: SamplerSettings, presetId: string): SamplerPresetMutationResponse {
  return { preset: getSamplerPreset(settings, presetId), sampler: toSettingsSamplerOverview(settings) };
}

export async function createSamplerPreset(
  input: CreateSamplerPresetCommand,
  { samplerSettings }: SamplerPresetMutationDependencies,
): Promise<SamplerPresetMutationResponse> {
  assertReplyLimitBelowContext(input);
  let id = '';

  const updated = await samplerSettings.update((current) => {
    id = generateUniquePresetId(input.name, new Set(current.presets.map((preset) => preset.id)));

    return addSamplerPreset(current, { ...input, id });
  });

  return toMutationResponse(updated, id);
}

export async function updateSamplerPreset(
  presetId: string,
  input: UpdateSamplerPresetCommand,
  { samplerSettings }: SamplerPresetMutationDependencies,
): Promise<SamplerPresetMutationResponse> {
  assertReplyLimitBelowContext(input);
  const updated = await samplerSettings.update((current) => replaceSamplerPreset(current, { ...input, id: presetId }));

  return toMutationResponse(updated, presetId);
}

export async function deleteSamplerPreset(
  presetId: string,
  { samplerSettings }: SamplerPresetMutationDependencies,
): Promise<DeleteSamplerPresetResponse> {
  const updated = await samplerSettings.update((current) => removeSamplerPreset(current, presetId));

  return { sampler: toSettingsSamplerOverview(updated) };
}

export async function setActiveSamplerPreset(
  presetId: string,
  { samplerSettings }: SamplerPresetMutationDependencies,
): Promise<SetActiveSamplerPresetResponse> {
  const updated = await samplerSettings.update((current) => chooseSamplerPreset(current, presetId));

  return { sampler: toSettingsSamplerOverview(updated) };
}
