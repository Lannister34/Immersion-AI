import type { ProviderSettings } from '../domain/provider-settings.js';

export type ProviderSettingsChange = (current: ProviderSettings) => ProviderSettings;

export interface ProviderSettingsStore {
  read(): ProviderSettings;
  update(change: ProviderSettingsChange): Promise<ProviderSettings>;
}
