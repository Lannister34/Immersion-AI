import { LIBRARY_IMPORT_MAX_BYTES } from '@immersion/contracts/fields';
import { describe, expect, it } from 'vitest';

import { findImportFileRefusal } from './import-file-refusal';

describe('findImportFileRefusal', () => {
  it('takes a file at the import limit, and an empty one, which the API answers for', () => {
    expect(findImportFileRefusal({ size: LIBRARY_IMPORT_MAX_BYTES })).toBeNull();
    expect(findImportFileRefusal({ size: 0 })).toBeNull();
  });

  it('refuses a file one byte over the import limit', () => {
    expect(findImportFileRefusal({ size: LIBRARY_IMPORT_MAX_BYTES + 1 })).toBe('Файл больше 7 МБ — импорт невозможен.');
  });
});
