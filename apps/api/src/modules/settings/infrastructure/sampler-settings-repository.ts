import type { LogPort } from '../../../platform/logging/log-port.js';
import type { SamplerSettingsChange, SamplerSettingsStore } from '../application/sampler-settings-store.js';
import type { UserSettingsDocument, UserSettingsRecord } from '../application/user-settings-document.js';
import type { SamplerSettings } from '../domain/sampler-settings.js';
import { decodeSamplerSettings, encodeSamplerSettings } from './stored-sampler-settings.js';

export interface SamplerSettingsRepositoryOptions {
  readonly document: UserSettingsDocument;
  readonly logger: LogPort;
}

export class SamplerSettingsRepository implements SamplerSettingsStore {
  private readonly document: UserSettingsDocument;
  private readonly logger: LogPort;
  private readonly reportedFields = new Set<string>();

  constructor({ document, logger }: SamplerSettingsRepositoryOptions) {
    this.document = document;
    this.logger = logger;
  }

  read(): SamplerSettings {
    return this.decode(this.document.read());
  }

  async update(change: SamplerSettingsChange): Promise<SamplerSettings> {
    const stored = await this.document.update((document) => {
      const current = this.decode(document);

      return encodeSamplerSettings({ current, next: change(current), document });
    });

    return this.decode(stored);
  }

  private decode(document: UserSettingsRecord): SamplerSettings {
    const { settings, ignoredFields } = decodeSamplerSettings(document);
    const fields = ignoredFields.filter((field) => !this.reportedFields.has(field));

    if (fields.length > 0) {
      for (const field of fields) this.reportedFields.add(field);

      this.logger.warn(
        { fields },
        'Stored sampler settings do not fully decode; the listed values read as defaults and the listed entries are skipped',
      );
    }

    return settings;
  }
}
