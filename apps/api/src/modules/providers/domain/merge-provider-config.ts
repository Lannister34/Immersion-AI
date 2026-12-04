import type { PatchProviderSettingsCommand } from '@immersion/contracts/providers';

import type { ProviderConnectionConfig } from './provider-settings.js';
import { isSameProviderOrigin } from './provider-url-origin.js';

type ProviderConfigPatch = NonNullable<PatchProviderSettingsCommand['config']>;

function movesToAnotherOrigin(currentUrl: string, nextUrl: string): boolean {
  return nextUrl.trim() !== currentUrl.trim() && !isSameProviderOrigin(currentUrl, nextUrl);
}

function mergeModel(current: string | null, patched: string | undefined): string | null {
  if (patched === undefined) return current;

  return patched.length > 0 ? patched : null;
}

function mergeApiKey(current: string | null, patch: ProviderConfigPatch, originChanged: boolean): string | null {
  const newApiKey = patch.apiKey?.trim() ?? '';

  if (newApiKey.length > 0) return newApiKey;

  return patch.apiKey !== undefined || originChanged ? null : current;
}

export function mergeProviderConfig(
  current: ProviderConnectionConfig,
  patch: ProviderConfigPatch | undefined,
): ProviderConnectionConfig {
  if (!patch) {
    return current;
  }

  const originChanged = patch.url ? movesToAnotherOrigin(current.url, patch.url) : false;

  return {
    url: patch.url || current.url,
    apiKey: mergeApiKey(current.apiKey, patch, originChanged),
    model: mergeModel(current.model, patch.model),
  };
}
