import type { SettingsProfile } from '@immersion/contracts/settings';

import type { SamplerSettings } from '../domain/sampler-settings.js';

export interface SettingsSnapshot {
  readonly profile: SettingsProfile;
  readonly sampler: SamplerSettings;
}

export interface SettingsReader {
  read(): SettingsSnapshot;
}
