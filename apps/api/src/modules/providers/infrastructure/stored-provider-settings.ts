import { type ProviderType, ProviderTypeSchema } from '@immersion/contracts/providers';

import { readStoredField } from '../../../platform/storage/read-stored-field.js';
import { storedObjectOrEmpty } from '../../../platform/storage/stored-object-or-empty.js';
import { StoredObjectSchema } from '../../../platform/storage/stored-object-schema.js';
import type { UserSettingsRecord } from '../../settings/index.js';
import { getProviderDefaultModel, getProviderDefaultUrl } from '../domain/provider-catalog.js';
import {
  createDefaultProviderConfig,
  createDefaultProviderConfigs,
  createDefaultProviderSettings,
  type ProviderConnectionConfig,
  type ProviderConnectionConfigs,
  type ProviderSettings,
} from '../domain/provider-settings.js';
import {
  StoredActiveProviderSchema,
  StoredBackendModeSchema,
  type StoredConnectionPreset,
  StoredConnectionPresetSchema,
  StoredConnectionPresetsSchema,
  StoredProviderTextSchema,
} from './stored-provider-settings-schema.js';

export interface DecodedProviderSettings {
  readonly settings: ProviderSettings;
  readonly ignoredFields: readonly string[];
}

interface LegacyConnection {
  readonly provider: ProviderType;
  readonly config: ProviderConnectionConfig;
}

const DOMAIN_CONFIG_KEYS = new Set(['url', 'apiKey', 'model']);

function nonBlankOrNull(text: string | undefined): string | null {
  return text !== undefined && text.trim().length > 0 ? text : null;
}

function decodeProviderConfig(type: ProviderType, stored: unknown, ignoredFields: string[]): ProviderConnectionConfig {
  const field = `providerConfigs.${type}`;
  const config = readStoredField(StoredObjectSchema, stored, field, ignoredFields);

  if (config === undefined) return createDefaultProviderConfig(type);

  const url =
    config.url === undefined
      ? getProviderDefaultUrl(type)
      : (readStoredField(StoredProviderTextSchema, config.url, `${field}.url`, ignoredFields) ?? '');
  const apiKey = readStoredField(StoredProviderTextSchema, config.apiKey, `${field}.apiKey`, ignoredFields);
  const model = readStoredField(StoredProviderTextSchema, config.model, `${field}.model`, ignoredFields);

  return {
    url,
    apiKey: nonBlankOrNull(apiKey),
    model: nonBlankOrNull(model) ?? getProviderDefaultModel(type),
  };
}

function decodeProviderConfigs(stored: Record<string, unknown>, ignoredFields: string[]): ProviderConnectionConfigs {
  return {
    koboldcpp: decodeProviderConfig('koboldcpp', stored.koboldcpp, ignoredFields),
    custom: decodeProviderConfig('custom', stored.custom, ignoredFields),
    openai: decodeProviderConfig('openai', stored.openai, ignoredFields),
    anthropic: decodeProviderConfig('anthropic', stored.anthropic, ignoredFields),
  };
}

function readConnectionPresets(document: UserSettingsRecord, ignoredFields: string[]): StoredConnectionPreset[] {
  const presets = readStoredField(
    StoredConnectionPresetsSchema,
    document.connectionPresets,
    'connectionPresets',
    ignoredFields,
  );

  return (presets ?? []).flatMap((preset, index) => {
    const parsed = StoredConnectionPresetSchema.safeParse(preset);

    if (parsed.success) return [parsed.data];

    ignoredFields.push(`connectionPresets.${index}`);

    return [];
  });
}

function migrateLegacyConnectionPresets(
  document: UserSettingsRecord,
  ignoredFields: string[],
): LegacyConnection | null {
  const presets = readConnectionPresets(document, ignoredFields);
  const activeId = readStoredField(
    StoredProviderTextSchema,
    document.activeConnectionPresetId,
    'activeConnectionPresetId',
    ignoredFields,
  );
  const activePreset = presets.find((preset) => preset.id === activeId) ?? presets[0];

  if (!activePreset?.url) return null;

  const provider = activePreset.provider ?? 'custom';

  return {
    provider,
    config: {
      url: activePreset.url,
      apiKey: nonBlankOrNull(activePreset.apiKey),
      model: nonBlankOrNull(activePreset.model) ?? getProviderDefaultModel(provider),
    },
  };
}

function configsWithLegacyConnection(legacy: LegacyConnection | null): ProviderConnectionConfigs {
  const defaults = createDefaultProviderConfigs();

  return legacy === null ? defaults : { ...defaults, [legacy.provider]: legacy.config };
}

export function decodeProviderSettings(document: UserSettingsRecord): DecodedProviderSettings {
  const ignoredFields: string[] = [];
  const defaults = createDefaultProviderSettings();
  const mode = readStoredField(StoredBackendModeSchema, document.backendMode, 'backendMode', ignoredFields);
  const activeProvider = readStoredField(
    StoredActiveProviderSchema,
    document.activeProvider,
    'activeProvider',
    ignoredFields,
  );
  const storedConfigs = readStoredField(StoredObjectSchema, document.providerConfigs, 'providerConfigs', ignoredFields);
  const legacy = storedConfigs === undefined ? migrateLegacyConnectionPresets(document, ignoredFields) : null;

  return {
    settings: {
      mode: mode ?? defaults.mode,
      activeProvider: activeProvider ?? legacy?.provider ?? defaults.activeProvider,
      providerConfigs:
        storedConfigs === undefined
          ? configsWithLegacyConnection(legacy)
          : decodeProviderConfigs(storedConfigs, ignoredFields),
    },
    ignoredFields,
  };
}

function encodeProviderConfig(config: ProviderConnectionConfig, stored: unknown): Record<string, unknown> {
  const unknownKeys = Object.entries(storedObjectOrEmpty(stored)).filter(([key]) => !DOMAIN_CONFIG_KEYS.has(key));

  return {
    ...Object.fromEntries(unknownKeys),
    url: config.url,
    ...(config.apiKey === null ? {} : { apiKey: config.apiKey }),
    ...(config.model === null ? {} : { model: config.model }),
  };
}

export function encodeProviderSettings(settings: ProviderSettings, document: UserSettingsRecord): UserSettingsRecord {
  const storedConfigs = storedObjectOrEmpty(document.providerConfigs);
  const encodedConfigs = ProviderTypeSchema.options.map((type) => [
    type,
    encodeProviderConfig(settings.providerConfigs[type], storedConfigs[type]),
  ]);

  return {
    ...document,
    backendMode: settings.mode,
    activeProvider: settings.activeProvider,
    providerConfigs: { ...storedConfigs, ...Object.fromEntries(encodedConfigs) },
  };
}
