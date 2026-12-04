import type { ProviderSettingsSnapshot } from '@immersion/contracts/providers';

import { toProviderSettingsSnapshot } from '../domain/provider-settings-snapshot.js';
import type { ProviderSettingsStore } from './provider-settings-store.js';

export interface GetProviderSettingsDependencies {
  readonly providerSettings: Pick<ProviderSettingsStore, 'read'>;
}

export async function getProviderSettings({
  providerSettings,
}: GetProviderSettingsDependencies): Promise<ProviderSettingsSnapshot> {
  return toProviderSettingsSnapshot(providerSettings.read());
}
