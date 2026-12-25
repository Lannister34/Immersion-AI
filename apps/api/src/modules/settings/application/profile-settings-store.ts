import type { SettingsProfile } from '@immersion/contracts/settings';

export interface ProfileSettingsStore {
  read(): SettingsProfile;
  replace(profile: SettingsProfile): Promise<SettingsProfile>;
}
