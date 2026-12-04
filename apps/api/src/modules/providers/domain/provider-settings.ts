import type { ProviderMode, ProviderType } from '@immersion/contracts/providers';

import { getProviderDefaultModel, getProviderDefaultUrl } from './provider-catalog.js';

export const DEFAULT_OPENAI_COMPATIBLE_MODEL = 'local-model';

export interface ProviderConnectionConfig {
  readonly url: string;
  readonly apiKey: string | null;
  readonly model: string | null;
}

export type ProviderConnectionConfigs = Readonly<Record<ProviderType, ProviderConnectionConfig>>;

export interface ProviderSettings {
  readonly mode: ProviderMode;
  readonly activeProvider: ProviderType;
  readonly providerConfigs: ProviderConnectionConfigs;
}

export function createDefaultProviderConfig(type: ProviderType): ProviderConnectionConfig {
  return { url: getProviderDefaultUrl(type), apiKey: null, model: getProviderDefaultModel(type) };
}

export function createDefaultProviderConfigs(): ProviderConnectionConfigs {
  return {
    koboldcpp: createDefaultProviderConfig('koboldcpp'),
    custom: createDefaultProviderConfig('custom'),
    openai: createDefaultProviderConfig('openai'),
    anthropic: createDefaultProviderConfig('anthropic'),
  };
}

export function createDefaultProviderSettings(): ProviderSettings {
  return { mode: 'builtin', activeProvider: 'custom', providerConfigs: createDefaultProviderConfigs() };
}

export function withProviderConfig(
  settings: ProviderSettings,
  type: ProviderType,
  config: ProviderConnectionConfig,
): ProviderSettings {
  return { ...settings, providerConfigs: { ...settings.providerConfigs, [type]: config } };
}
