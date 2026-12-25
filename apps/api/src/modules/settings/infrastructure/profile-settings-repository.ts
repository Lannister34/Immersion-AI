import type { SettingsProfile } from '@immersion/contracts/settings';

import type { LogPort } from '../../../platform/logging/log-port.js';
import { createIgnoredFieldLog, type IgnoredFieldLog } from '../../../platform/storage/ignored-field-log.js';
import type { ProfileSettingsStore, ProfileWriteGuard } from '../application/profile-settings-store.js';
import type { UserSettingsDocument, UserSettingsRecord } from '../application/user-settings-document.js';
import { decodeProfileSettings, encodeProfileSettings } from './stored-profile-settings.js';

export interface ProfileSettingsRepositoryOptions {
  readonly document: UserSettingsDocument;
  readonly logger: LogPort;
}

export class ProfileSettingsRepository implements ProfileSettingsStore {
  private readonly document: UserSettingsDocument;
  private readonly logIgnoredFields: IgnoredFieldLog;

  constructor({ document, logger }: ProfileSettingsRepositoryOptions) {
    this.document = document;
    this.logIgnoredFields = createIgnoredFieldLog(
      logger,
      'Stored profile settings have values that do not decode; using defaults for those fields',
    );
  }

  read(): SettingsProfile {
    return this.decode(this.document.read());
  }

  async replace(profile: SettingsProfile, guard: ProfileWriteGuard): Promise<SettingsProfile> {
    const written = await this.document.update((stored) => {
      guard.assertWritable(decodeProfileSettings(stored).profile);

      return encodeProfileSettings(profile, stored);
    });

    return this.decode(written);
  }

  decode(document: UserSettingsRecord): SettingsProfile {
    const { profile, ignoredFields } = decodeProfileSettings(document);
    this.logIgnoredFields(ignoredFields);

    return profile;
  }
}
