import type { SamplerPresetSummary } from '@immersion/contracts/settings';

import type { IgnoredField } from '../../../platform/storage/ignored-field.js';
import { isStoredObject } from '../../../platform/storage/stored-object.js';
import type { UserSettingsRecord } from '../application/user-settings-document.js';
import { DEFAULT_SAMPLER_PRESET } from '../domain/default-sampler-preset.js';
import type { SamplerSettings } from '../domain/sampler-settings.js';
import { StoredSamplerPresetSchema } from './stored-sampler-preset-schema.js';
import { STORED_SAMPLING_KEYS } from './stored-sampling-keys.js';

export interface DecodedSamplerSettings {
  readonly settings: SamplerSettings;
  readonly ignoredFields: readonly IgnoredField[];
}

export interface EncodeSamplerSettingsInput {
  readonly current: SamplerSettings;
  readonly next: SamplerSettings;
  readonly document: UserSettingsRecord;
}

interface StoredPresetEntry {
  readonly stored: Readonly<Record<string, unknown>>;
  readonly preset: SamplerPresetSummary;
}

type DecodedPresets = Pick<SamplerSettings, 'presets' | 'nonPresetEntryIds'>;

const STORED_PRESET_KEYS = {
  id: 'id',
  name: 'name',
  ...STORED_SAMPLING_KEYS,
} as const satisfies Record<keyof SamplerPresetSummary, string>;
const PRESET_KEY_PAIRS = Object.entries(STORED_PRESET_KEYS);

function decodePresetEntry(stored: unknown): StoredPresetEntry | null {
  if (!isStoredObject(stored)) return null;

  const parsed = StoredSamplerPresetSchema.safeParse(
    Object.fromEntries(PRESET_KEY_PAIRS.map(([key, storedKey]) => [key, stored[storedKey]])),
  );

  return parsed.success ? { stored, preset: parsed.data } : null;
}

function degradedPresetFields({ stored, preset }: StoredPresetEntry): string[] {
  const decoded = new Map<string, unknown>(Object.entries(preset));

  return PRESET_KEY_PAIRS.filter(
    ([key, storedKey]) => stored[storedKey] !== undefined && stored[storedKey] !== decoded.get(key),
  ).map(([, storedKey]) => `samplerPresets.${preset.id}.${storedKey}`);
}

function readStoredPresets(document: UserSettingsRecord): readonly unknown[] {
  return Array.isArray(document.samplerPresets) ? document.samplerPresets : [];
}

function decodePresets(document: UserSettingsRecord, ignoredFields: IgnoredField[]): DecodedPresets {
  if (document.samplerPresets !== undefined && !Array.isArray(document.samplerPresets)) {
    ignoredFields.push('samplerPresets');
  }

  const presets = new Map<string, SamplerPresetSummary>();
  const nonPresetEntryIds = new Set<string>();

  for (const [index, stored] of readStoredPresets(document).entries()) {
    const entry = decodePresetEntry(stored);

    if (entry === null || presets.has(entry.preset.id)) {
      ignoredFields.push({ path: `samplerPresets.${index}`, entry: stored });
      if (entry === null && isStoredObject(stored) && typeof stored.id === 'string') nonPresetEntryIds.add(stored.id);
      continue;
    }

    presets.set(entry.preset.id, entry.preset);
    ignoredFields.push(...degradedPresetFields(entry));
  }

  const [first = DEFAULT_SAMPLER_PRESET, ...rest] = presets.values();

  return { presets: [first, ...rest], nonPresetEntryIds };
}

function collectPresetIds(presets: SamplerSettings['presets']): ReadonlySet<string> {
  return new Set(presets.map((preset) => preset.id));
}

function decodeChosenPresetId(
  document: UserSettingsRecord,
  presetIds: ReadonlySet<string>,
  ignoredFields: IgnoredField[],
): string | null {
  const stored = document.activePresetId;

  if (typeof stored === 'string') return presetIds.has(stored) ? stored : null;

  if (stored !== undefined) ignoredFields.push('activePresetId');

  return null;
}

function resolveBoundPresetId(storedPresetId: string, presetIds: ReadonlySet<string>): string | undefined {
  return [storedPresetId, storedPresetId.trim()].find((presetId) => presetIds.has(presetId));
}

function decodeModelBindings(
  document: UserSettingsRecord,
  presetIds: ReadonlySet<string>,
  ignoredFields: IgnoredField[],
): ReadonlyMap<string, string> {
  const stored = document.modelPresetMap;
  const modelBindings = new Map<string, string>();

  if (!isStoredObject(stored)) {
    if (stored !== undefined) ignoredFields.push('modelPresetMap');

    return modelBindings;
  }

  for (const [storedModelName, storedPresetId] of Object.entries(stored)) {
    if (typeof storedPresetId !== 'string') {
      ignoredFields.push(`modelPresetMap.${storedModelName}`);
      continue;
    }

    const modelName = storedModelName.trim();
    const presetId = resolveBoundPresetId(storedPresetId, presetIds);

    if (modelName.length > 0 && presetId !== undefined && !modelBindings.has(modelName)) {
      modelBindings.set(modelName, presetId);
    }
  }

  return modelBindings;
}

export function decodeSamplerSettings(document: UserSettingsRecord): DecodedSamplerSettings {
  const ignoredFields: IgnoredField[] = [];
  const { presets, nonPresetEntryIds } = decodePresets(document, ignoredFields);
  const presetIds = collectPresetIds(presets);

  return {
    settings: {
      presets,
      nonPresetEntryIds,
      chosenPresetId: decodeChosenPresetId(document, presetIds, ignoredFields),
      modelBindings: decodeModelBindings(document, presetIds, ignoredFields),
    },
    ignoredFields,
  };
}

function encodePreset(preset: SamplerPresetSummary): Record<string, unknown> {
  const values = new Map<string, unknown>(Object.entries(preset));

  return Object.fromEntries(PRESET_KEY_PAIRS.map(([key, storedKey]) => [storedKey, values.get(key)]));
}

function encodePresets({ current, next, document }: EncodeSamplerSettingsInput): unknown[] {
  const untouchedPresets = new Set(current.presets);
  const nextPresets = new Map(next.presets.map((preset) => [preset.id, preset]));
  const unwrittenPresets = new Map(nextPresets);
  const storedEntries = readStoredPresets(document).flatMap((stored) => {
    const entry = decodePresetEntry(stored);

    if (entry === null) return [stored];

    const { id } = entry.preset;
    const nextPreset = nextPresets.get(id);

    if (nextPreset === undefined) return [];

    const isShadowedDuplicate = !unwrittenPresets.delete(id);

    return isShadowedDuplicate || untouchedPresets.has(nextPreset)
      ? [stored]
      : [{ ...entry.stored, ...encodePreset(nextPreset) }];
  });

  return [...storedEntries, ...Array.from(unwrittenPresets.values(), encodePreset)];
}

function isBoundToRemovedPreset(
  storedPresetId: unknown,
  currentPresetIds: ReadonlySet<string>,
  nextPresetIds: ReadonlySet<string>,
): boolean {
  if (typeof storedPresetId !== 'string') return false;

  const presetId = resolveBoundPresetId(storedPresetId, currentPresetIds);

  return presetId !== undefined && !nextPresetIds.has(presetId);
}

function findChangedModelNames(
  { current, next }: EncodeSamplerSettingsInput,
  nextPresetIds: ReadonlySet<string>,
): ReadonlySet<string> {
  const unboundNames = [...current.modelBindings]
    .filter(([modelName, presetId]) => !next.modelBindings.has(modelName) && nextPresetIds.has(presetId))
    .map(([modelName]) => modelName);
  const reboundNames = [...next.modelBindings]
    .filter(([modelName, presetId]) => current.modelBindings.get(modelName) !== presetId)
    .map(([modelName]) => modelName);

  return new Set([...unboundNames, ...reboundNames]);
}

function encodeModelPresetMap(input: EncodeSamplerSettingsInput): unknown {
  const { current, next, document } = input;
  const currentPresetIds = collectPresetIds(current.presets);
  const nextPresetIds = collectPresetIds(next.presets);
  const changedModelNames = findChangedModelNames(input, nextPresetIds);
  const stored = document.modelPresetMap;

  if (changedModelNames.size === 0 && !isStoredObject(stored)) return stored;

  const encoded = new Map<string, unknown>();

  for (const [storedModelName, storedPresetId] of isStoredObject(stored) ? Object.entries(stored) : []) {
    if (isBoundToRemovedPreset(storedPresetId, currentPresetIds, nextPresetIds)) continue;

    const modelName = storedModelName.trim();
    const presetId = next.modelBindings.get(modelName);

    if (!changedModelNames.has(modelName)) {
      encoded.set(storedModelName, storedPresetId);
    } else if (presetId !== undefined) {
      encoded.set(modelName, presetId);
    }
  }

  for (const [modelName, presetId] of next.modelBindings) {
    if (changedModelNames.has(modelName)) encoded.set(modelName, presetId);
  }

  return Object.fromEntries(encoded);
}

export function encodeSamplerSettings(input: EncodeSamplerSettingsInput): UserSettingsRecord {
  const { current, next, document } = input;
  const modelPresetMap = encodeModelPresetMap(input);

  return {
    ...document,
    samplerPresets: encodePresets(input),
    ...(next.chosenPresetId === current.chosenPresetId ? {} : { activePresetId: next.chosenPresetId }),
    ...(modelPresetMap === undefined ? {} : { modelPresetMap }),
  };
}
