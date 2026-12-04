import type { PatchProviderSettingsCommand, ProviderSettingsSnapshot } from '@immersion/contracts/providers';

import { mergeProviderConfig } from '../domain/merge-provider-config.js';
import { withProviderConfig } from '../domain/provider-settings.js';
import { toProviderSettingsSnapshot } from '../domain/provider-settings-snapshot.js';
import type { ProviderSettingsStore } from './provider-settings-store.js';

export interface PatchProviderSettingsDependencies {
  readonly providerSettings: Pick<ProviderSettingsStore, 'update'>;
}

export async function patchProviderSettings(
  command: PatchProviderSettingsCommand,
  { providerSettings }: PatchProviderSettingsDependencies,
): Promise<ProviderSettingsSnapshot> {
  const updated = await providerSettings.update((current) => {
    const activeProvider = command.activeProvider ?? current.activeProvider;
    const switched = { ...current, activeProvider, mode: command.mode ?? current.mode };

    return withProviderConfig(
      switched,
      activeProvider,
      mergeProviderConfig(current.providerConfigs[activeProvider], command.config),
    );
  });

  return toProviderSettingsSnapshot(updated);
}
