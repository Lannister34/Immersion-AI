import type { ProviderConfigView, ProviderSettingsSnapshot } from '@immersion/contracts/providers';

import { providerDefinitions } from './provider-catalog.js';
import type { ProviderConnectionConfig, ProviderSettings } from './provider-settings.js';
import { readUsableApiKey } from './usable-api-key.js';

export function toProviderConfigView(config: ProviderConnectionConfig): ProviderConfigView {
  return {
    url: config.url,
    ...(config.model === null ? {} : { model: config.model }),
    apiKeyConfigured: readUsableApiKey(config.apiKey) !== null,
  };
}

export function toProviderSettingsSnapshot(settings: ProviderSettings): ProviderSettingsSnapshot {
  const { koboldcpp, custom, openai, anthropic } = settings.providerConfigs;

  return {
    mode: settings.mode,
    activeProvider: settings.activeProvider,
    providerConfigs: {
      koboldcpp: toProviderConfigView(koboldcpp),
      custom: toProviderConfigView(custom),
      openai: toProviderConfigView(openai),
      anthropic: toProviderConfigView(anthropic),
    },
    providerDefinitions: [...providerDefinitions],
  };
}
