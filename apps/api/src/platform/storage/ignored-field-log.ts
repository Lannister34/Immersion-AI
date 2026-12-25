import type { LogPort } from '../logging/log-port.js';
import type { IgnoredField } from './ignored-field.js';

export type IgnoredFieldLog = (ignoredFields: readonly IgnoredField[]) => void;

function identityOf(field: IgnoredField): string {
  return typeof field === 'string' ? field : JSON.stringify([field.path, field.entry]);
}

function pathOf(field: IgnoredField): string {
  return typeof field === 'string' ? field : field.path;
}

export function createIgnoredFieldLog(logger: LogPort, message: string): IgnoredFieldLog {
  let reported: ReadonlySet<string> = new Set();

  return (ignoredFields) => {
    const previouslyReported = reported;
    reported = new Set(ignoredFields.map(identityOf));
    const fields = ignoredFields.filter((field) => !previouslyReported.has(identityOf(field))).map(pathOf);

    if (fields.length > 0) logger.warn({ fields }, message);
  };
}
