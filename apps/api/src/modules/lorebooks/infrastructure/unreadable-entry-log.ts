import type { LogPort } from '../../../platform/logging/log-port.js';

export interface UnreadableEntryLogOptions {
  readonly directory: string;
  readonly logger: LogPort;
}

export interface UnreadableEntryLog {
  report(fileName: string, places: readonly string[]): void;
  forget(fileName: string): void;
  forgetAllExcept(fileNames: readonly string[]): void;
}

export function createUnreadableEntryLog({ directory, logger }: UnreadableEntryLogOptions): UnreadableEntryLog {
  const reportedPlaces = new Map<string, string>();

  return {
    report(fileName, places) {
      if (places.length === 0) {
        reportedPlaces.delete(fileName);
        return;
      }

      const cause = JSON.stringify(places);
      if (reportedPlaces.get(fileName) === cause) return;
      reportedPlaces.set(fileName, cause);
      logger.warn(
        { directory, entries: places, fileName },
        'Lorebooks: entries that are not objects are skipped and kept in the file',
      );
    },

    forget(fileName) {
      reportedPlaces.delete(fileName);
    },

    forgetAllExcept(fileNames) {
      const kept = new Set(fileNames);
      for (const fileName of reportedPlaces.keys()) {
        if (!kept.has(fileName)) reportedPlaces.delete(fileName);
      }
    },
  };
}
