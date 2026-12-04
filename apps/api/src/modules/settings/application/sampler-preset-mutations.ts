import type {
  CreateSamplerPresetCommand,
  DeleteSamplerPresetResponse,
  SamplerPresetMutationResponse,
  SetActiveSamplerPresetResponse,
  UpdateSamplerPresetCommand,
} from '@immersion/contracts/settings';
import { replyLimitExceedsContext } from '@immersion/domain/prompting';

import { getSettingsOverview } from './get-settings-overview.js';
import { ReplyLimitExceedsContextError } from './reply-limit-exceeds-context-error.js';
import { encodeSamplerPreset, type StoredSamplerPreset } from './sampler-preset-encoding.js';
import { generateUniquePresetId } from './sampler-preset-id.js';
import type { UserSettingsDocument } from './user-settings-document.js';

export interface SamplerPresetMutationDependencies {
  readonly userSettings: UserSettingsDocument;
}

export class SamplerPresetNotFoundError extends Error {
  constructor(presetId: string) {
    super(`Предустановка не найдена: ${presetId}`);
    this.name = 'SamplerPresetNotFoundError';
  }
}

export class LastSamplerPresetError extends Error {
  constructor() {
    super('Нельзя удалить последнюю предустановку.');
    this.name = 'LastSamplerPresetError';
  }
}

function readStoredPresets(source: Record<string, unknown>): StoredSamplerPreset[] {
  const raw = Array.isArray(source.samplerPresets) ? source.samplerPresets : [];
  const presets: StoredSamplerPreset[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const candidate = entry as StoredSamplerPreset & Record<string, unknown>;
    if (typeof candidate.id !== 'string' || typeof candidate.name !== 'string') continue;
    presets.push(candidate);
  }
  return presets;
}

function readStoredModelPresetMap(source: Record<string, unknown>): Record<string, string> {
  const raw = source.modelPresetMap;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const map: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof key === 'string' && typeof value === 'string') {
      map[key] = value;
    }
  }
  return map;
}

function assertReplyLimitBelowContext(input: CreateSamplerPresetCommand | UpdateSamplerPresetCommand): void {
  const settings = { maxContextLength: input.maxContextLength, maxTokens: input.maxTokens };
  if (replyLimitExceedsContext(settings)) {
    throw new ReplyLimitExceedsContextError(settings);
  }
}

function projectMutationResponse(
  presetId: string,
  dependencies: SamplerPresetMutationDependencies,
): SamplerPresetMutationResponse {
  const overview = getSettingsOverview(dependencies);
  const preset = overview.sampler.presets.find((entry) => entry.id === presetId);
  if (!preset) {
    throw new SamplerPresetNotFoundError(presetId);
  }
  return {
    preset,
    sampler: overview.sampler,
  };
}

export async function createSamplerPreset(
  input: CreateSamplerPresetCommand,
  dependencies: SamplerPresetMutationDependencies,
): Promise<SamplerPresetMutationResponse> {
  assertReplyLimitBelowContext(input);
  let id = '';

  await dependencies.userSettings.update((source) => {
    const existing = readStoredPresets(source);
    const existingIds = new Set(existing.map((preset) => preset.id));
    id = generateUniquePresetId(input.name, existingIds);
    const nextPreset = encodeSamplerPreset(id, input);

    return {
      ...source,
      samplerPresets: [...existing, nextPreset],
    };
  });

  return projectMutationResponse(id, dependencies);
}

export async function updateSamplerPreset(
  presetId: string,
  input: UpdateSamplerPresetCommand,
  dependencies: SamplerPresetMutationDependencies,
): Promise<SamplerPresetMutationResponse> {
  assertReplyLimitBelowContext(input);
  await dependencies.userSettings.update((source) => {
    const existing = readStoredPresets(source);
    const index = existing.findIndex((preset) => preset.id === presetId);
    if (index < 0) {
      throw new SamplerPresetNotFoundError(presetId);
    }
    const nextPresets = [...existing];
    nextPresets[index] = encodeSamplerPreset(presetId, input);

    return {
      ...source,
      samplerPresets: nextPresets,
    };
  });

  return projectMutationResponse(presetId, dependencies);
}

export async function deleteSamplerPreset(
  presetId: string,
  dependencies: SamplerPresetMutationDependencies,
): Promise<DeleteSamplerPresetResponse> {
  await dependencies.userSettings.update((source) => {
    const existing = readStoredPresets(source);
    const index = existing.findIndex((preset) => preset.id === presetId);
    if (index < 0) {
      throw new SamplerPresetNotFoundError(presetId);
    }
    if (existing.length <= 1) {
      throw new LastSamplerPresetError();
    }

    const nextPresets = existing.filter((preset) => preset.id !== presetId);
    const currentActiveId = typeof source.activePresetId === 'string' ? source.activePresetId : null;
    const nextActiveId = currentActiveId === presetId ? (nextPresets[0]?.id ?? null) : currentActiveId;
    const modelPresetMap = readStoredModelPresetMap(source);
    const nextModelPresetMap: Record<string, string> = {};
    for (const [modelName, mappedPresetId] of Object.entries(modelPresetMap)) {
      if (mappedPresetId !== presetId) {
        nextModelPresetMap[modelName] = mappedPresetId;
      }
    }

    const nextSource: Record<string, unknown> = {
      ...source,
      samplerPresets: nextPresets,
      modelPresetMap: nextModelPresetMap,
    };
    if (nextActiveId !== null) {
      nextSource.activePresetId = nextActiveId;
    }

    return nextSource;
  });

  return { sampler: getSettingsOverview(dependencies).sampler };
}

export async function setActiveSamplerPreset(
  presetId: string,
  dependencies: SamplerPresetMutationDependencies,
): Promise<SetActiveSamplerPresetResponse> {
  await dependencies.userSettings.update((source) => {
    const existing = readStoredPresets(source);
    if (!existing.some((preset) => preset.id === presetId)) {
      throw new SamplerPresetNotFoundError(presetId);
    }

    return {
      ...source,
      activePresetId: presetId,
    };
  });

  return { sampler: getSettingsOverview(dependencies).sampler };
}
