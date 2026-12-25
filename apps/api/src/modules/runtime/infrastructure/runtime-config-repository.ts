import path from 'node:path';

import type { RuntimeConfigCommand, RuntimeConfigSnapshot } from '@immersion/contracts/runtime';

import { createSerialQueue, type SerialQueue } from '../../../platform/concurrency/serial-queue.js';
import { errnoCodeOf } from '../../../platform/errno.js';
import type { LogPort } from '../../../platform/logging/log-port.js';
import { createIgnoredFieldLog, type IgnoredFieldLog } from '../../../platform/storage/ignored-field-log.js';
import type { UserSettingsDocument } from '../../settings/index.js';
import type { RuntimeConfigStore } from '../application/runtime-config-store.js';
import { directoryIdentity } from './directory-identity.js';
import { mayParentSegmentFollowLink } from './may-parent-segment-follow-link.js';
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
  private readonly logger: LogPort;
  private readonly logIgnoredFields: IgnoredFieldLog;
  private readonly merges: SerialQueue = createSerialQueue();

  constructor({ dataRoot, defaultModelsDir, document, logger }: RuntimeConfigRepositoryOptions) {
    this.dataRoot = dataRoot;
    this.defaultModelsDir = defaultModelsDir;
    this.document = document;
    this.logger = logger;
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
      modelsDirs: config.modelsDirs.map((directory) => this.absoluteDirectory(directory)),
    };
  }

  async merge(patch: RuntimeConfigCommand): Promise<void> {
    await this.merges.run(async () => {
      const storedPatch = patch.modelsDirs
        ? { ...patch, modelsDirs: await this.uniqueAbsoluteDirectories(patch.modelsDirs) }
        : patch;

      await this.document.update((existing) => mergeRuntimeConfig(storedPatch, existing));
    });
  }

  private absoluteDirectory(directory: string): string {
    return path.isAbsolute(directory) ? directory : path.resolve(this.dataRoot, directory);
  }

  private async uniqueAbsoluteDirectories(directories: readonly string[]): Promise<string[]> {
    const directoryByIdentity = new Map<string, string>();

    for (const spelled of directories) {
      const absolute = this.absoluteDirectory(spelled);
      const directory = mayParentSegmentFollowLink(absolute, process.platform) ? absolute : path.resolve(absolute);
      const identity = await directoryIdentity(directory, process.platform, (error) =>
        this.logger.warn(
          { code: errnoCodeOf(error), directory },
          'Could not resolve the real path of a models directory; it is saved, and may repeat another one',
        ),
      );

      if (!directoryByIdentity.has(identity)) directoryByIdentity.set(identity, directory);
    }

    return [...directoryByIdentity.values()];
  }
}
