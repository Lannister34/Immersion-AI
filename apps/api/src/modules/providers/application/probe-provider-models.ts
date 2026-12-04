import type { ProviderConnectionResponse, ProviderModelsProbeCommand } from '@immersion/contracts/providers';

import type { ProviderSettings } from '../domain/provider-settings.js';
import { isSameProviderOrigin } from '../domain/provider-url-origin.js';
import { readUsableApiKey } from '../domain/usable-api-key.js';
import type { ProviderModelsFetchDependencies } from './fetch-provider-models.js';
import type { ProviderSettingsStore } from './provider-settings-store.js';
import { requestProviderModels } from './request-provider-models.js';

export interface ProbeProviderModelsDependencies extends ProviderModelsFetchDependencies {
  readonly providerSettings: Pick<ProviderSettingsStore, 'read'>;
}

function findStoredKeyForUrl(settings: ProviderSettings, command: ProviderModelsProbeCommand): string | null {
  const stored = settings.providerConfigs[command.provider];
  const storedKey = readUsableApiKey(stored.apiKey);

  if (!storedKey) {
    return null;
  }

  return isSameProviderOrigin(stored.url, command.url) ? storedKey : null;
}

export async function probeProviderModels(
  command: ProviderModelsProbeCommand,
  dependencies: ProbeProviderModelsDependencies,
): Promise<ProviderConnectionResponse> {
  const apiKey =
    command.apiKey === undefined
      ? findStoredKeyForUrl(dependencies.providerSettings.read(), command)
      : command.apiKey.trim() || null;

  return requestProviderModels({ apiKey, provider: command.provider, url: command.url }, dependencies);
}
