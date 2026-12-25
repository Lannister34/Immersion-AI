import type { SamplerSettings } from '../domain/sampler-settings.js';

export type SamplerSettingsChange = (current: SamplerSettings) => SamplerSettings;

export interface SamplerSettingsStore {
  read(): SamplerSettings;
  update(change: SamplerSettingsChange): Promise<SamplerSettings>;
}
