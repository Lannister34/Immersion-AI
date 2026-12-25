import type { SettingsReader, SettingsSnapshot } from '../application/settings-reader.js';
import type { UserSettingsDocument } from '../application/user-settings-document.js';
import type { ProfileSettingsRepository } from './profile-settings-repository.js';
import type { SamplerSettingsRepository } from './sampler-settings-repository.js';

export interface StoredSettingsReaderOptions {
  readonly document: Pick<UserSettingsDocument, 'read'>;
  readonly profileSettings: Pick<ProfileSettingsRepository, 'decode'>;
  readonly samplerSettings: Pick<SamplerSettingsRepository, 'decode'>;
}

export class StoredSettingsReader implements SettingsReader {
  private readonly document: Pick<UserSettingsDocument, 'read'>;
  private readonly profileSettings: Pick<ProfileSettingsRepository, 'decode'>;
  private readonly samplerSettings: Pick<SamplerSettingsRepository, 'decode'>;

  constructor({ document, profileSettings, samplerSettings }: StoredSettingsReaderOptions) {
    this.document = document;
    this.profileSettings = profileSettings;
    this.samplerSettings = samplerSettings;
  }

  read(): SettingsSnapshot {
    const stored = this.document.read();

    return { profile: this.profileSettings.decode(stored), sampler: this.samplerSettings.decode(stored) };
  }
}
