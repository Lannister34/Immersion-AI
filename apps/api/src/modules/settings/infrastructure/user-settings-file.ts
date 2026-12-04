import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';

import type { SerialQueue } from '../../../platform/concurrency/serial-queue.js';
import { errnoCodeOf } from '../../../platform/errno-code.js';
import type { LogPort } from '../../../platform/logging/log-port.js';
import { writeJsonFileAtomically } from '../../../platform/storage/atomic-file.js';
import { UnreadableUserSettingsError } from '../application/unreadable-user-settings-error.js';
import type {
  UserSettingsDocument,
  UserSettingsMutator,
  UserSettingsRecord,
} from '../application/user-settings-document.js';
import { UserSettingsReadFailedError } from '../application/user-settings-read-failed-error.js';
import { decodeUserSettings } from './user-settings-decoding.js';

export interface UserSettingsFileOptions {
  readonly filePath: string;
  readonly logger: LogPort;
  readonly queue: SerialQueue;
}

export class UserSettingsFile implements UserSettingsDocument {
  private readonly filePath: string;
  private readonly logger: LogPort;
  private readonly queue: SerialQueue;

  constructor({ filePath, logger, queue }: UserSettingsFileOptions) {
    this.filePath = filePath;
    this.logger = logger;
    this.queue = queue;
  }

  read(): UserSettingsRecord {
    let bytes: Uint8Array;

    try {
      bytes = fs.readFileSync(this.filePath);
    } catch (error) {
      const errnoCode = errnoCodeOf(error);

      if (errnoCode !== 'ENOENT') {
        this.logger.warn(
          { err: error, errnoCode, filePath: this.filePath },
          'Could not read the settings file from disk; showing defaults',
        );
      }

      return {};
    }

    const decoded = decodeUserSettings(bytes);

    if (!decoded.ok) {
      this.logger.warn(
        { filePath: this.filePath, reason: decoded.reason },
        'The settings file does not decode as a JSON object; showing defaults',
      );

      return {};
    }

    return decoded.document;
  }

  update(mutate: UserSettingsMutator): Promise<UserSettingsRecord> {
    return this.queue.run(async () => {
      const next = await mutate(await this.readForUpdate());

      await fsPromises.mkdir(path.dirname(this.filePath), { recursive: true });
      await writeJsonFileAtomically(this.filePath, next);

      return next;
    });
  }

  private async readForUpdate(): Promise<UserSettingsRecord> {
    let bytes: Uint8Array;

    try {
      bytes = await fsPromises.readFile(this.filePath);
    } catch (error) {
      const errnoCode = errnoCodeOf(error);

      if (errnoCode === 'ENOENT') {
        return {};
      }

      throw new UserSettingsReadFailedError({ filePath: this.filePath, errnoCode, cause: error });
    }

    const decoded = decodeUserSettings(bytes);

    if (!decoded.ok) {
      throw new UnreadableUserSettingsError({ filePath: this.filePath, reason: decoded.reason });
    }

    return decoded.document;
  }
}
