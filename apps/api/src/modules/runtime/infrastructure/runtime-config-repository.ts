import path from 'node:path';

import type { RuntimeConfigCommand, RuntimeConfigSnapshot } from '@immersion/contracts/runtime';

import type { LogPort } from '../../../platform/logging/log-port.js';
import { createIgnoredFieldLog, type IgnoredFieldLog } from '../../../platform/storage/ignored-field-log.js';
import type { UserSettingsDocument } from '../../settings/index.js';
import type { RuntimeConfigStore } from '../application/runtime-config-store.js';
import { decodeRuntimeConfig, mergeRuntimeConfig } from './stored-runtime-config.js';

export interface RuntimeConfigRepositoryOptions {
  readonly dataRoot: string;
  readonly defaultModelsDir: () => string;
  readonly document: UserSettingsDocument;
  readonly logger: LogPort;
}

export class RuntimeConfigRepository implements RuntimeConfigStore {
  private readonly dataRoot: string;
  private readonly defaultModelsDir: () => string;
  private readonly document: UserSettingsDocument;
  private readonly logIgnoredFields: IgnoredFieldLog;

  constructor({ dataRoot, defaultModelsDir, document, logger }: RuntimeConfigRepositoryOptions) {
    this.dataRoot = dataRoot;
    this.defaultModelsDir = defaultModelsDir;
    this.document = document;
    this.logIgnoredFields = createIgnoredFieldLog(
      logger,
      'Stored runtime settings have fields that are unknown or do not decode; they stay in the file and are not used',
    );
  }

  read(): RuntimeConfigSnapshot {
    const { config, ignoredFields } = decodeRuntimeConfig(this.document.read(), this.defaultModelsDir());
    this.logIgnoredFields(ignoredFields);

    return {
      ...config,
      modelsDirs: config.modelsDirs.map((directory) =>
        path.isAbsolute(directory) ? directory : path.resolve(this.dataRoot, directory),
      ),
    };
  }

  async merge(patch: RuntimeConfigCommand): Promise<void> {
    await this.document.update((existing) => mergeRuntimeConfig(patch, existing));
  }
}
