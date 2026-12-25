import { describe, expect, it } from 'vitest';

import { createCapturingLogger } from '../../test-support/capturing-logger.js';
import { createIgnoredFieldLog } from './ignored-field-log.js';

function reportedFields(...reads: Parameters<ReturnType<typeof createIgnoredFieldLog>>[0][]) {
  const logs = createCapturingLogger();
  const log = createIgnoredFieldLog(logs.logger, 'Поля не читаются');

  for (const ignoredFields of reads) log(ignoredFields);

  return { fields: logs.lines.map((line) => line.fields), text: JSON.stringify(logs.lines) };
}

describe('createIgnoredFieldLog', () => {
  it('logs a field once while it stays ignored and only the new one when another joins it', () => {
    expect(reportedFields(['имя'], ['имя'], ['имя', 'порт'], ['порт', 'имя']).fields).toEqual([['имя'], ['порт']]);
  });

  it('logs nothing while nothing is ignored', () => {
    expect(reportedFields([], []).fields).toEqual([]);
  });

  it('logs a field again when it breaks after it was repaired', () => {
    expect(reportedFields(['имя'], [], ['имя']).fields).toEqual([['имя'], ['имя']]);
  });

  it('logs another bad list entry at a position that was already reported, without its value', () => {
    const { fields, text } = reportedFields(
      [{ path: 'список.0', entry: { name: 'секрет' } }],
      [{ path: 'список.0', entry: { name: 'секрет' } }],
      [{ path: 'список.0', entry: 'другой секрет' }],
    );

    expect(fields).toEqual([['список.0'], ['список.0']]);
    expect(text).not.toContain('секрет');
  });

  it('logs only the bad entry that is new when two share a value', () => {
    expect(
      reportedFields(
        [{ path: 'список.0', entry: null }],
        [
          { path: 'список.0', entry: null },
          { path: 'список.1', entry: null },
        ],
      ).fields,
    ).toEqual([['список.0'], ['список.1']]);
  });
});
