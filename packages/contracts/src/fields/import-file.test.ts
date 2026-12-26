import { describe, expect, it } from 'vitest';

import { ImportCharacterCardCommandSchema } from '../characters/index.js';
import { ImportLorebookCommandSchema } from '../lorebooks/index.js';
import { ImportScenarioCommandSchema } from '../scenarios/index.js';
import {
  LIBRARY_IMPORT_FILE_NAME_MAX_LENGTH,
  LIBRARY_IMPORT_MAX_BYTES,
  LIBRARY_IMPORT_MAX_WHOLE_MEGABYTES,
} from './upload-limits.js';

const IMPORT_COMMANDS = [
  { command: 'a character card', schema: ImportCharacterCardCommandSchema },
  { command: 'a lorebook', schema: ImportLorebookCommandSchema },
  { command: 'a scenario', schema: ImportScenarioCommandSchema },
];

describe('library import limits', () => {
  it('keeps the value of every limit', () => {
    expect({
      LIBRARY_IMPORT_FILE_NAME_MAX_LENGTH,
      LIBRARY_IMPORT_MAX_BYTES,
      LIBRARY_IMPORT_MAX_WHOLE_MEGABYTES,
    }).toEqual({
      LIBRARY_IMPORT_FILE_NAME_MAX_LENGTH: 255,
      LIBRARY_IMPORT_MAX_BYTES: 7_500_000,
      LIBRARY_IMPORT_MAX_WHOLE_MEGABYTES: 7,
    });
  });

  it.each(IMPORT_COMMANDS)('takes 10,000,000 base64 characters of $command and refuses one more', ({ schema }) => {
    const parses = (length: number): boolean =>
      schema.safeParse({ contentBase64: 'A'.repeat(length), fileName: 'Мыс.json' }).success;

    expect(parses(10_000_000)).toBe(true);
    expect(parses(10_000_001)).toBe(false);
  });

  it.each(IMPORT_COMMANDS)('takes the longest file name a disk allows for $command and refuses a longer one', ({
    schema,
  }) => {
    const parses = (fileName: string): boolean => schema.safeParse({ contentBase64: 'e30=', fileName }).success;

    expect(parses(`${'я'.repeat(250)}.json`)).toBe(true);
    expect(parses(`${'я'.repeat(251)}.json`)).toBe(false);
    expect(parses(' ')).toBe(false);
  });

  it.each(IMPORT_COMMANDS)('lets the API answer for an empty file of $command', ({ schema }) => {
    expect(schema.safeParse({ contentBase64: '', fileName: 'Мыс.json' }).success).toBe(true);
  });
});
