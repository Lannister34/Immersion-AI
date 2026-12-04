import type { LogPort } from '../../../platform/logging/log-port.js';
import type { UserSettingsDocument, UserSettingsRecord } from '../../settings/index.js';
import type { ProviderSettingsChange, ProviderSettingsStore } from '../application/provider-settings-store.js';
import type { ProviderSettings } from '../domain/provider-settings.js';
import { decodeProviderSettings, encodeProviderSettings } from './stored-provider-settings.js';

export interface ProviderSettingsRepositoryOptions {
  readonly document: UserSettingsDocument;
  readonly logger: LogPort;
}

export class ProviderSettingsRepository implements ProviderSettingsStore {
  private readonly document: UserSettingsDocument;
  private readonly logger: LogPort;
  private reportedIgnoredFields = '';

  constructor({ document, logger }: ProviderSettingsRepositoryOptions) {
    this.document = document;
    this.logger = logger;
  }

  read(): ProviderSettings {
    return this.decode(this.document.read());
  }

  async update(change: ProviderSettingsChange): Promise<ProviderSettings> {
    const stored = await this.document.update((existing) =>
      encodeProviderSettings(change(this.decode(existing)), existing),
    );

    return this.decode(stored);
  }

  private decode(document: UserSettingsRecord): ProviderSettings {
    const { settings, ignoredFields } = decodeProviderSettings(document);
    const signature = ignoredFields.join('\n');

    if (signature !== this.reportedIgnoredFields) {
      this.reportedIgnoredFields = signature;

      if (ignoredFields.length > 0) {
        this.logger.warn(
          { fields: ignoredFields },
          'Stored provider settings have values that do not decode; using defaults for those fields',
        );
      }
    }

    return settings;
  }
}
