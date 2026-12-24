import type { LogPort } from '../logging/log-port.js';

export type IgnoredFieldLog = (ignoredFields: readonly string[]) => void;

export function createIgnoredFieldLog(logger: LogPort, message: string): IgnoredFieldLog {
  const reportedFields = new Set<string>();

  return (ignoredFields) => {
    const fields = ignoredFields.filter((field) => !reportedFields.has(field));

    if (fields.length === 0) return;

    for (const field of fields) reportedFields.add(field);

    logger.warn({ fields }, message);
  };
}
