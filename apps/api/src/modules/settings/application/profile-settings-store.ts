import type { SettingsProfile } from '@immersion/contracts/settings';

export interface ProfileWriteGuard {
  assertWritable(current: SettingsProfile): void;
}

export interface ProfileSettingsStore {
  read(): SettingsProfile;
  replace(profile: SettingsProfile, guard: ProfileWriteGuard): Promise<SettingsProfile>;
}
