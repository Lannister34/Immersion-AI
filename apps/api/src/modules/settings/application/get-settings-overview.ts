import type { SettingsOverviewResponse } from '@immersion/contracts/settings';

import type { SettingsReader } from './settings-reader.js';
import { toSettingsSamplerOverview } from './settings-sampler-overview.js';

export interface GetSettingsOverviewDependencies {
  readonly settingsReader: SettingsReader;
}

export function getSettingsOverview({ settingsReader }: GetSettingsOverviewDependencies): SettingsOverviewResponse {
  const { profile, sampler } = settingsReader.read();

  return { profile, sampler: toSettingsSamplerOverview(sampler) };
}
