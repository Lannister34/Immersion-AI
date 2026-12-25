import { errnoCodeOf } from '../errno.js';
import type { LogPort } from '../logging/log-port.js';
import type { JsonFileDamage } from './json-file-decoding.js';

export interface SkippedFileLogOptions {
  readonly directory: string;
  readonly logger: LogPort;
}

export interface SkippedFileLog {
  warnDamaged(fileName: string, damage: JsonFileDamage, modifiedAtMs: number): void;
  warnUnopened(fileName: string, error: unknown): void;
  forget(fileName: string): void;
}

export function createSkippedFileLog({ directory, logger }: SkippedFileLogOptions): SkippedFileLog {
  const reportedStates = new Map<string, string>();

  function isNewState(fileName: string, state: string): boolean {
    if (reportedStates.get(fileName) === state) return false;
    reportedStates.set(fileName, state);
    return true;
  }

  return {
    warnDamaged(fileName, damage, modifiedAtMs) {
      if (!isNewState(fileName, `${damage} ${modifiedAtMs}`)) return;
      logger.warn({ damage, directory, fileName }, 'Library: a damaged file is skipped and never overwritten');
    },

    warnUnopened(fileName, error) {
      if (!isNewState(fileName, `unopened ${errnoCodeOf(error) ?? ''}`)) return;
      logger.warn({ directory, err: error, fileName }, 'Library: skipped a file that could not be opened');
    },

    forget(fileName) {
      reportedStates.delete(fileName);
    },
  };
}
