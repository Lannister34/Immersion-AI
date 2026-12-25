import type { SamplerPresetSummary } from '@immersion/contracts/settings';

import { LastSamplerPresetError } from './last-sampler-preset-error.js';
import { ModelBindingNotFoundError } from './model-binding-not-found-error.js';
import { SamplerPresetNotFoundError } from './sampler-preset-not-found-error.js';

export interface SamplerSettings {
  readonly presets: readonly [SamplerPresetSummary, ...SamplerPresetSummary[]];
  readonly nonPresetEntryIds: ReadonlySet<string>;
  readonly chosenPresetId: string | null;
  readonly modelBindings: ReadonlyMap<string, string>;
}

export function getSamplerPreset(settings: SamplerSettings, presetId: string): SamplerPresetSummary {
  const preset = settings.presets.find((candidate) => candidate.id === presetId);

  if (preset === undefined) {
    throw new SamplerPresetNotFoundError(presetId);
  }

  return preset;
}

export function getActivePresetId(settings: SamplerSettings): string {
  return settings.chosenPresetId ?? settings.presets[0].id;
}

export function resolveSamplerPresetForModel(
  settings: SamplerSettings,
  modelName: string | null,
): SamplerPresetSummary {
  const boundPresetId = settings.modelBindings.get(modelName?.trim() ?? '');

  return getSamplerPreset(settings, boundPresetId ?? getActivePresetId(settings));
}

export function getTakenPresetIds(settings: SamplerSettings): ReadonlySet<string> {
  return new Set([...settings.nonPresetEntryIds, ...settings.presets.map((preset) => preset.id)]);
}

export function addSamplerPreset(settings: SamplerSettings, preset: SamplerPresetSummary): SamplerSettings {
  return { ...settings, presets: [...settings.presets, preset] };
}

export function replaceSamplerPreset(settings: SamplerSettings, preset: SamplerPresetSummary): SamplerSettings {
  const replaced = getSamplerPreset(settings, preset.id);
  const [first, ...rest] = settings.presets;
  const replace = (candidate: SamplerPresetSummary) => (candidate === replaced ? preset : candidate);

  return { ...settings, presets: [replace(first), ...rest.map(replace)] };
}

export function removeSamplerPreset(settings: SamplerSettings, presetId: string): SamplerSettings {
  const removed = getSamplerPreset(settings, presetId);
  const [first, ...rest] = settings.presets.filter((preset) => preset !== removed);

  if (first === undefined) {
    throw new LastSamplerPresetError();
  }

  return {
    ...settings,
    presets: [first, ...rest],
    chosenPresetId: settings.chosenPresetId === presetId ? first.id : settings.chosenPresetId,
    modelBindings: new Map([...settings.modelBindings].filter(([, boundPresetId]) => boundPresetId !== presetId)),
  };
}

export function chooseSamplerPreset(settings: SamplerSettings, presetId: string): SamplerSettings {
  return { ...settings, chosenPresetId: getSamplerPreset(settings, presetId).id };
}

export function bindModel(settings: SamplerSettings, modelName: string, presetId: string): SamplerSettings {
  const trimmedModelName = modelName.trim();

  if (trimmedModelName.length === 0) {
    throw new ModelBindingNotFoundError(modelName);
  }

  const preset = getSamplerPreset(settings, presetId);

  return { ...settings, modelBindings: new Map(settings.modelBindings).set(trimmedModelName, preset.id) };
}

export function unbindModel(settings: SamplerSettings, modelName: string): SamplerSettings {
  const modelBindings = new Map(settings.modelBindings);

  if (!modelBindings.delete(modelName)) {
    throw new ModelBindingNotFoundError(modelName);
  }

  return { ...settings, modelBindings };
}
